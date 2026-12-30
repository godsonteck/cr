import type { VercelRequest, VercelResponse } from '@vercel/node';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { db } from '../src/database.js';
import { adminSessions, passwordResetTokens, users, orders } from '../src/db/schema.js';
import { requireAuth, signToken } from './_auth.js';
import { getPaystackSecretKey } from './_paystack.js';
import { checkRateLimit, getClientIp } from './_ratelimit.js';
import { scheduleWelcomeEmail } from './_customer-emails.js';
import { getEmailConfig, sendEmail } from './_email.js';
import { logEmail } from './_email-log.js';
import { passwordResetEmail } from './_email-templates.js';
import {
  buildPasswordResetUrl,
  generatePasswordResetToken,
  hashPasswordResetToken,
  PASSWORD_RESET_TTL_MINUTES,
  PASSWORD_RESET_TTL_MS,
} from './_password-reset.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(256),
  password: z.string().min(8, 'Password must be at least 8 characters long').max(128),
});

const adminLoginSchema = z.object({
  email: z.string().email(),
  pin: z.string().min(4),
  name: z.string().optional(),
  role: z.string().optional(),
});

const googleLoginSchema = z.object({ credential: z.string().min(20) });
const paystackInitializeSchema = z.object({
  orderId: z.string().uuid(),
  callbackUrl: z.string().url(),
});
function stripPassword(user: typeof users.$inferSelect) {
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

function isAllowedCallbackUrl(rawUrl: string, req: VercelRequest): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost)) {
    return false;
  }

  const isProd = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  if (!isProd && parsed.hostname.endsWith('.example.test')) {
    return true;
  }

  const allowedOrigins = new Set<string>();
  for (const candidate of [process.env.PUBLIC_SITE_URL, process.env.APP_URL]) {
    if (!candidate) continue;
    try {
      allowedOrigins.add(new URL(candidate).origin);
    } catch {}
  }
  if (process.env.VERCEL_URL) {
    allowedOrigins.add(`https://${process.env.VERCEL_URL}`);
  }
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (hostHeader) {
    allowedOrigins.add(`https://${hostHeader}`);
    if (hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1')) {
      allowedOrigins.add(`http://${hostHeader}`);
    }
  }

  if (allowedOrigins.has(parsed.origin)) return true;
  if (parsed.hostname === 'crcosmeticsgh.com' || parsed.hostname.endsWith('.crcosmeticsgh.com')) return true;
  if (!isProd && isLocalHost) return true;
  return allowedOrigins.size === 0 && !isProd;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const { method, query, body } = req;

  try {
    // Used by the browser to restore a persisted session.  Never infer an
    // administrator session from localStorage alone: a customer JWT is valid
    // authentication, but it must not unlock catalog administration.
    if (method === 'GET' && query.action === 'session') {
      const auth = await requireAuth(req, res);
      if (!auth) return;

      return res.status(200).json({
        authenticated: true,
        role: auth.role,
        email: auth.email,
        adminName: auth.adminName,
        adminRole: auth.adminRole,
      });
    }

    if (method === 'POST') {
      // Rate-limit login attempts per IP and target account
      const clientIp = getClientIp(req.headers as Record<string, string | string[] | undefined>);
      const action = typeof query.action === 'string' ? query.action : 'customer';
      const rl = checkRateLimit(`auth:${clientIp}:${action}`, 10, 15 * 60 * 1000);
      if (!rl.allowed) {
        res.setHeader('Retry-After', Math.ceil((rl.resetAt - Date.now()) / 1000).toString());
        return res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes and try again.' });
      }
      if (action === 'admin' || action === 'customer') {
        const targetEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        if (targetEmail) {
          const emailLimit = checkRateLimit(`auth-email:${action}:${targetEmail}`, action === 'admin' ? 8 : 15, 15 * 60 * 1000);
          if (!emailLimit.allowed) {
            res.setHeader('Retry-After', Math.ceil((emailLimit.resetAt - Date.now()) / 1000).toString());
            return res.status(429).json({ error: 'Too many login attempts for this account. Please wait 15 minutes and try again.' });
          }
        }
      }

      if (action === 'forgot-password') {
        const genericMessage = 'If an account matches that email, we have sent password reset instructions.';
        const parsed = forgotPasswordSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
        const email = parsed.data.email.toLowerCase();

        // Do not let repeated requests spam a mailbox. Always answer generically
        // so this endpoint cannot be used to discover registered addresses.
        const emailLimit = checkRateLimit(`auth-forgot-email:${email}`, 3, 15 * 60 * 1000);
        if (!emailLimit.allowed) {
          return res.status(200).json({ ok: true, message: genericMessage });
        }

        try {
          const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
          if (!user || !user.isActive) {
            return res.status(200).json({ ok: true, message: genericMessage });
          }

          const config = getEmailConfig();
          if (!config.configured || !config.siteUrl) {
            console.warn('Password reset email skipped: email service or public site URL is not configured.');
            return res.status(200).json({ ok: true, message: genericMessage });
          }

          const token = generatePasswordResetToken();
          const tokenHash = hashPasswordResetToken(token);
          const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

          // Only the newest reset link for an account remains valid.
          await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, user.id));
          await db.insert(passwordResetTokens).values({
            userId: user.id,
            tokenHash,
            expiresAt,
          });

          const resetUrl = buildPasswordResetUrl(token, config.siteUrl);
          const { subject, html } = passwordResetEmail({
            name: user.fullName,
            resetUrl,
            expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
          });
          const result = await sendEmail({ to: user.email, subject, html });
          await logEmail({
            recipient: user.email,
            recipientName: user.fullName,
            subject,
            kind: 'password_reset',
            result,
            userId: user.id,
          });
        } catch (error) {
          console.error('Forgot password error:', error instanceof Error ? error.message : error);
        }

        return res.status(200).json({ ok: true, message: genericMessage });
      }

      if (action === 'reset-password') {
        const parsed = resetPasswordSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({
            error: parsed.error.issues[0]?.message || 'Invalid password reset details.',
          });
        }

        const tokenHash = hashPasswordResetToken(parsed.data.token);
        const now = new Date();
        const newPasswordHash = await bcrypt.hash(parsed.data.password, 12);
        const resetUser = await db.transaction(async (tx) => {
          const [claimed] = await tx
            .update(passwordResetTokens)
            .set({ usedAt: now })
            .where(and(
              eq(passwordResetTokens.tokenHash, tokenHash),
              isNull(passwordResetTokens.usedAt),
              gt(passwordResetTokens.expiresAt, now),
            ))
            .returning();

          if (!claimed) return null;

          const [user] = await tx.select().from(users).where(eq(users.id, claimed.userId)).limit(1);
          if (!user || !user.isActive) return null;

          await tx.update(users)
            .set({ passwordHash: newPasswordHash, updatedAt: now })
            .where(eq(users.id, user.id));

          // Invalidate every reset token for this account after a successful reset.
          await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, user.id));
          return user;
        });

        if (!resetUser) {
          return res.status(400).json({
            error: 'This password reset link is invalid or has expired. Please request a new one.',
          });
        }

        return res.status(200).json({
          ok: true,
          message: 'Your password has been updated. You can now sign in with your new password.',
        });
      }

      if (action === 'admin') {
        const parsed = adminLoginSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({ error: 'Invalid admin credentials', details: parsed.error.flatten() });
        }

        const email = parsed.data.email.trim().toLowerCase();
        const { pin } = parsed.data;

        let [admin] = await db
          .select()
          .from(adminSessions)
          .where(eq(adminSessions.email, email))
          .limit(1);

        // Bootstrap the configured first admin if production was deployed
        // before the database seed ran. Existing accounts remain authoritative.
        const initialPin = process.env.ADMIN_INITIAL_PIN?.trim();
        const initialEmail = (process.env.ADMIN_EMAIL || 'admin@crcosmetics.com').trim().toLowerCase();
        if (initialPin && email === initialEmail && pin === initialPin) {
          const initialPinHash = await bcrypt.hash(initialPin, 12);
          if (!admin) {
            [admin] = await db.insert(adminSessions).values({
              adminName: 'CR Admin',
              adminRole: 'Super Admin',
              email: initialEmail,
              pinHash: initialPinHash,
              isActive: true,
            }).onConflictDoNothing().returning();
          } else if (!admin.lastLoginAt && !await bcrypt.compare(pin, admin.pinHash)) {
            [admin] = await db.update(adminSessions)
              .set({ pinHash: initialPinHash, isActive: true })
              .where(eq(adminSessions.id, admin.id))
              .returning();
          }
        }

        if (!admin || !admin.isActive) {
          return res.status(401).json({ error: 'Invalid admin credentials' });
        }

        const validPin = await bcrypt.compare(pin, admin.pinHash);
        if (!validPin) {
          return res.status(401).json({ error: 'Invalid admin credentials' });
        }

        await db.update(adminSessions).set({ lastLoginAt: new Date() }).where(eq(adminSessions.id, admin.id));

        const token = signToken({
          sub: admin.id,
          email: admin.email,
          role: 'admin',
          adminRole: admin.adminRole,
          adminName: admin.adminName,
        }, '12h');

        return res.status(200).json({
          token,
          admin: {
            id: admin.id,
            adminName: admin.adminName,
            adminRole: admin.adminRole,
            email: admin.email,
          },
        });
      }

      if (action === 'google') {
        const parsed = googleLoginSchema.safeParse(body);
        const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
        if (!parsed.success || !clientId) return res.status(500).json({ error: 'Google sign-in is not configured on the server' });

        const googleResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(parsed.data.credential)}`);
        if (!googleResponse.ok) return res.status(401).json({ error: 'Google credential could not be verified' });
        const googleUser = await googleResponse.json() as { sub?: string; email?: string; email_verified?: string | boolean; name?: string; aud?: string | string[]; iss?: string };
        const audienceMatches = Array.isArray(googleUser.aud) ? googleUser.aud.includes(clientId) : googleUser.aud === clientId;
        if (!googleUser.sub || !googleUser.email || (googleUser.email_verified !== 'true' && googleUser.email_verified !== true) || !audienceMatches || (googleUser.iss !== 'accounts.google.com' && googleUser.iss !== 'https://accounts.google.com')) {
          return res.status(401).json({ error: 'Google account verification failed' });
        }

        const email = googleUser.email.toLowerCase();
        let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        let createdNewUser = false;
        if (!user) {
          [user] = await db.insert(users).values({ email, fullName: googleUser.name || email.split('@')[0], phone: '', passwordHash: null }).returning();
          createdNewUser = true;
        } else if (!user.isActive) {
          return res.status(403).json({ error: 'This account is blocked' });
        }

        if (createdNewUser) {
          scheduleWelcomeEmail({ email: user.email, name: user.fullName, userId: user.id });
        }

        const token = signToken({ sub: user.id, email: user.email, role: 'customer', name: user.fullName });
        return res.status(200).json({ token, user: stripPassword(user) });
      }

      if (action === 'paystack-initialize') {
        const guestCheckoutKey = typeof body?.guestCheckoutKey === 'string' ? body.guestCheckoutKey : undefined;
        const auth = guestCheckoutKey ? null : await requireAuth(req, res);
        if (!guestCheckoutKey && !auth) return;
        const parsed = paystackInitializeSchema.safeParse(body);
        // Strip BOM (U+FEFF) and whitespace that PowerShell stdin may inject
        const secretKey = getPaystackSecretKey();
        if (!parsed.success) return res.status(400).json({ error: 'A valid pending order is required for Paystack checkout.' });
        if (!isAllowedCallbackUrl(parsed.data.callbackUrl, req)) {
          return res.status(400).json({ error: 'Invalid payment callback URL.' });
        }
        if (!secretKey) return res.status(503).json({ error: 'Paystack is not configured on the server.' });
        const [order] = await db.select().from(orders)
          .where(eq(orders.id, parsed.data.orderId))
          .limit(1);
        const ownsOrder = auth
          ? order?.userId === auth.sub
          : order?.userId == null && order?.idempotencyKey === guestCheckoutKey;
        if (!order || !ownsOrder) return res.status(404).json({ error: 'Order not found' });
        if (order.paymentMethod !== 'paystack' || !order.paymentReference) {
          return res.status(400).json({ error: 'This order is not ready for Paystack payment.' });
        }
        if (order.paymentStatus !== 'pending') return res.status(409).json({ error: 'This order is no longer awaiting payment.' });

        const paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: Math.round(Number(order.total) * 100),
            currency: 'GHS',
            email: auth?.email || order.shippingAddress.email,
            reference: order.paymentReference,
            callback_url: parsed.data.callbackUrl,
            metadata: { order_id: order.id, user_id: auth?.sub || null, guest_checkout: !auth },
          }),
          signal: AbortSignal.timeout(8000),
        });
        const payload = await paystackResponse.json() as { status?: boolean; message?: string; data?: { authorization_url?: string; reference?: string } };
        if (!paystackResponse.ok || !payload.status || !payload.data?.authorization_url) return res.status(502).json({ error: payload.message || 'Paystack checkout could not be started' });
        return res.status(200).json({ checkoutUrl: payload.data.authorization_url, reference: payload.data.reference || order.paymentReference });
      }

      const parsed = loginSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid credentials', details: parsed.error.flatten() });
      }

      const { email, password } = parsed.data;
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

      if (!user || !user.isActive) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const validPassword = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
      if (!validPassword) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const token = signToken({
        sub: user.id,
        email: user.email,
        role: 'customer',
        name: user.fullName,
      });

      return res.status(200).json({
        token,
        user: stripPassword(user),
      });
    }

    if (method === 'DELETE') {
      return res.status(200).json({ success: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error: any) {
    console.error('Auth API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
