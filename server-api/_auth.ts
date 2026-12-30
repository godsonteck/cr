import type { VercelRequest, VercelResponse } from '@vercel/node';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { db } from '../src/database.js';
import { adminSessions, users } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

const jwtSecret = process.env.JWT_SECRET?.trim();

if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters');
}

export type AuthSession = {
  sub: string;
  email: string;
  role: 'customer' | 'admin';
  adminRole?: string;
  adminName?: string;
  name?: string;
  iat?: number;
  exp?: number;
};

export type SessionKind = 'customer' | 'admin';

export const CUSTOMER_SESSION_COOKIE = 'cr_session';
export const ADMIN_SESSION_COOKIE = 'cr_admin_session';
const CUSTOMER_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function signToken(payload: Record<string, unknown>, expiresIn: SignOptions['expiresIn'] = '7d') {
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is missing');
  }

  return jwt.sign(payload, jwtSecret, { algorithm: 'HS256', expiresIn });
}

export function verifyToken(token: string): AuthSession {
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is missing');
  }

  return jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }) as AuthSession;
}

function parseCookies(header: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(header) ? header.join(';') : header || '';
  const cookies: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function cookieIsSecure() {
  if (process.env.VERCEL === '1') return true;
  const siteUrl = (process.env.PUBLIC_SITE_URL || process.env.APP_URL || '').trim();
  return siteUrl.startsWith('https://');
}

function cookieAttributes(maxAgeSeconds: number) {
  return [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(cookieIsSecure() ? ['Secure'] : []),
  ].join('; ');
}

function cookieName(kind: SessionKind) {
  return kind === 'admin' ? ADMIN_SESSION_COOKIE : CUSTOMER_SESSION_COOKIE;
}

/**
 * Store the session JWT in an HttpOnly cookie so page scripts (and therefore
 * any XSS payload) cannot read or exfiltrate it.
 */
export function setSessionCookie(res: VercelResponse, kind: SessionKind, token: string) {
  const maxAge = kind === 'admin' ? ADMIN_SESSION_MAX_AGE_SECONDS : CUSTOMER_SESSION_MAX_AGE_SECONDS;
  res.setHeader(
    'Set-Cookie',
    `${cookieName(kind)}=${encodeURIComponent(token)}; ${cookieAttributes(maxAge)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
}

export function clearSessionCookies(res: VercelResponse, kinds: SessionKind[] = ['customer', 'admin']) {
  const cookies = kinds.map((kind) => `${cookieName(kind)}=; ${cookieAttributes(0)}`);
  res.setHeader('Set-Cookie', cookies);
  res.setHeader('Cache-Control', 'private, no-store');
}

type AuthScope = 'admin' | 'customer' | 'none' | 'auto';

function getRequestedScope(req: VercelRequest): AuthScope {
  const raw = req.headers['x-auth-scope'];
  const value = (Array.isArray(raw) ? raw[0] : raw || '').toLowerCase().trim();
  if (value === 'admin' || value === 'customer' || value === 'none') return value;
  return 'auto';
}

type TokenCredential = { token: string; source: 'header' | 'cookie' };

function getRequestToken(req: VercelRequest, prefer: SessionKind = 'customer'): TokenCredential | null {
  const scope = getRequestedScope(req);
  // `X-Auth-Scope: none` explicitly opts out of all ambient cookies (used by
  // public/guest requests on a browser that is also signed in).
  if (scope === 'none') return null;

  // Legacy/API Bearer tokens are still accepted, but the first-party browser
  // client never stores or sends them.
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
    const token = authorization.slice(7).trim();
    if (token) return { token, source: 'header' };
  }

  const cookies = parseCookies(req.headers.cookie);
  let order: SessionKind[];
  if (scope === 'admin') {
    // Explicit admin scope must never fall back to a customer cookie, or a
    // shopper signed in on a shared browser would act as an admin identity.
    order = ['admin'];
  } else if (scope === 'customer') {
    // Likewise, customer/storefront calls ignore any ambient admin cookie.
    order = ['customer'];
  } else if (prefer === 'admin') {
    order = ['admin', 'customer'];
  } else {
    order = ['customer', 'admin'];
  }

  for (const kind of order) {
    const value = cookies[cookieName(kind)];
    if (value) return { token: value, source: 'cookie' };
  }
  return null;
}

/** True when the request carries a usable credential (Bearer or applicable cookie). */
export function hasAuthCredentials(req: VercelRequest): boolean {
  return Boolean(getRequestToken(req, 'customer'));
}

function isTrustedMutationOrigin(req: VercelRequest): boolean {
  const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string'
    ? req.headers['sec-fetch-site'].toLowerCase()
    : '';
  if (secFetchSite === 'same-origin') return true;
  if (secFetchSite && secFetchSite !== 'none') return false;

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  const source = origin || referer;
  if (!source) return false;

  try {
    const sourceHost = new URL(source).host.toLowerCase();
    const allowedHosts = new Set<string>();
    const directHost = req.headers.host;
    if (typeof directHost === 'string' && directHost) allowedHosts.add(directHost.toLowerCase());
    const forwardedHost = req.headers['x-forwarded-host'];
    const forwarding = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || '').split(',')[0]?.trim();
    if (forwarding) allowedHosts.add(forwarding.toLowerCase());
    for (const siteUrl of [process.env.PUBLIC_SITE_URL, process.env.APP_URL]) {
      if (!siteUrl) continue;
      try {
        allowedHosts.add(new URL(siteUrl).host.toLowerCase());
      } catch {
        // Ignore malformed environment values.
      }
    }
    return allowedHosts.has(sourceHost);
  } catch {
    return false;
  }
}

type SessionResolution =
  | { session: AuthSession; error?: undefined }
  | { session: null; status: 401 | 403; error: string };

async function resolveSession(
  req: VercelRequest,
  prefer: SessionKind = 'customer',
  quiet = false,
): Promise<SessionResolution> {
  const credential = getRequestToken(req, prefer);
  if (!credential) {
    return { session: null, status: 401, error: 'Authentication required' };
  }

  // Cookie-authenticated mutations must originate from our own site. SameSite
  // already blocks cross-site cookies in modern browsers; this is defence in
  // depth for state-changing requests.
  const method = (req.method || 'GET').toUpperCase();
  if (credential.source === 'cookie' && MUTATING_METHODS.has(method) && !isTrustedMutationOrigin(req)) {
    return { session: null, status: 403, error: 'Request origin is not allowed' };
  }

  try {
    const payload = verifyToken(credential.token);
    const userId = payload.sub;

    if (!userId || (payload.role !== 'customer' && payload.role !== 'admin') || typeof payload.email !== 'string') {
      return { session: null, status: 401, error: 'Invalid token payload' };
    }

    // For customers, verify the account is still active in the DB
    if (payload.role === 'customer') {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user || !user.isActive) {
        return { session: null, status: 401, error: 'User account is no longer active' };
      }
    }

    if (payload.role === 'admin') {
      const [admin] = await db.select({
        isActive: adminSessions.isActive,
        email: adminSessions.email,
        adminName: adminSessions.adminName,
        adminRole: adminSessions.adminRole,
      }).from(adminSessions).where(eq(adminSessions.id, userId)).limit(1);
      if (!admin || !admin.isActive) {
        return { session: null, status: 401, error: 'Administrator account is no longer active' };
      }
      payload.email = admin.email;
      payload.adminName = admin.adminName;
      payload.adminRole = admin.adminRole;
    }

    return { session: payload };
  } catch (error) {
    if (!quiet) {
      if (error instanceof jwt.TokenExpiredError) {
        console.warn('Expired authentication token rejected');
      } else {
        console.error('Token validation failed:', error);
      }
    }
    return { session: null, status: 401, error: 'Invalid or expired session' };
  }
}

/** Verify the session if present; never writes a response. */
export async function getOptionalAuth(
  req: VercelRequest,
  options?: { prefer?: SessionKind },
): Promise<AuthSession | null> {
  const result = await resolveSession(req, options?.prefer || 'customer', true);
  return result.session;
}

/** Verify an administrator session if present; never writes a response. */
export async function getOptionalAdmin(
  req: VercelRequest,
  allowedRoles?: readonly string[],
): Promise<AuthSession | null> {
  const auth = await getOptionalAuth(req, { prefer: 'admin' });
  if (!auth || auth.role !== 'admin') return null;
  if (allowedRoles && !allowedRoles.includes(auth.adminRole || '')) return null;
  return auth;
}

export async function requireAuth(
  req: VercelRequest,
  res: VercelResponse,
  options?: { prefer?: SessionKind },
): Promise<AuthSession | null> {
  const result = await resolveSession(req, options?.prefer || 'customer');
  if (!result.session) {
    res.status(result.status).json({ error: result.error });
    return null;
  }
  return result.session;
}

export async function requireAdmin(
  req: VercelRequest,
  res: VercelResponse,
  allowedRoles?: readonly string[],
): Promise<AuthSession | null> {
  const auth = await requireAuth(req, res, { prefer: 'admin' });
  if (!auth) {
    return null;
  }

  if (auth.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required' });
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(auth.adminRole || '')) {
    res.status(403).json({ error: 'Your administrator role does not allow this action' });
    return null;
  }

  return auth;
}
