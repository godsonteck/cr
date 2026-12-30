import crypto from 'crypto';
import { sql } from 'drizzle-orm';
import { db } from '../src/database.js';

/**
 * Rate limiting for Vercel serverless functions.
 *
 * Security-sensitive limits (login, registration, password reset, password
 * change) are stored in Postgres so they hold across every serverless
 * instance and every source IP. Buckets are keyed by the thing under attack
 * (email address, phone number, reset token, account id) and always include an
 * endpoint-wide cap.
 *
 * `checkRateLimit` remains an in-memory helper for best-effort, per-instance
 * limits on low-risk endpoints. Never rely on it alone for authentication.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number; // unix ms
}

const store = new Map<string, RateLimitEntry>();

// Prune stale entries every 500 requests to prevent unbounded memory growth
let pruneCounter = 0;
function maybePrune() {
  if (++pruneCounter < 500) return;
  pruneCounter = 0;
  const now = Date.now();
  for (const [key, entry] of store) {
    if (entry.resetAt < now) store.delete(key);
  }
}

/**
 * In-memory, per-instance limiter. Returns `true` while the caller is under
 * the limit. Only suitable as an extra layer, never as the sole protection.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  maybePrune();

  const now = Date.now();
  let entry = store.get(key);

  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + windowMs };
    store.set(key, entry);
  }

  entry.count += 1;
  const remaining = Math.max(0, maxRequests - entry.count);
  return { allowed: entry.count <= maxRequests, remaining, resetAt: entry.resetAt };
}

/**
 * Extract the most trustworthy client IP from Vercel / reverse-proxy headers.
 */
export function getClientIp(headers: Record<string, string | string[] | undefined>): string {
  const pickFirst = (header: string | string[] | undefined): string | null => {
    if (typeof header === 'string' && header.trim()) return header.split(',')[0].trim();
    if (Array.isArray(header) && header.length > 0 && header[0].trim()) return header[0].split(',')[0].trim();
    return null;
  };

  // Prefer platform-set edge IP headers before user-spoofable x-forwarded-for.
  return (
    pickFirst(headers['x-vercel-forwarded-for'])
    || pickFirst(headers['x-real-ip'])
    || pickFirst(headers['cf-connecting-ip'])
    || pickFirst(headers['x-forwarded-for'])
    || 'unknown'
  );
}

export interface RateLimitSpec {
  /** Human-readable bucket name, e.g. `forgot-email` or `forgot-global`. */
  name: string;
  /** The target being protected, e.g. an email address, phone, token hash or IP. */
  target: string;
  /** Maximum requests allowed inside the window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** The bucket that blocked the request, when `allowed` is false. */
  blockedBy?: string;
  /** Seconds until the blocking bucket resets. */
  retryAfterSeconds: number;
}

function digest(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Normalize an email for rate-limit keys so casing/whitespace cannot bypass limits. */
export function normalizeRateLimitEmail(email: unknown): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase().slice(0, 254);
}

/** Normalize a phone number to digits so +233 24 123 4567 and 0241234567 collapse sensibly. */
export function normalizeRateLimitPhone(phone: unknown): string {
  if (typeof phone !== 'string') return '';
  const digits = phone.replace(/\D+/g, '');
  if (!digits) return '';
  // Ghana numbers: +233241234567, 233241234567 and 0241234567 are the same line.
  if (digits.startsWith('233') && digits.length === 12) return `0${digits.slice(3)}`;
  return digits.slice(-15);
}

/**
 * Atomically consume one unit from a distributed, fixed-window bucket stored
 * in Postgres. The bucket key includes the window number, so a new window
 * always starts at 1 and old rows expire naturally.
 *
 * Fails closed: a database error propagates to the caller instead of silently
 * allowing the request through.
 */
export async function consumeRateLimit(
  scope: string,
  target: string,
  maxRequests: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowNumber = Math.floor(now / windowMs);
  const resetAt = (windowNumber + 1) * windowMs;
  const targetKey = target ? `${target.slice(0, 64)}:${digest(target).slice(0, 40)}` : digest(scope);
  const bucketKey = `rl:${scope}:${windowNumber}:${targetKey}`.slice(0, 250);

  // Periodic opportunistic cleanup of expired buckets.
  if (Math.random() < 0.02) {
    void db.execute(sql`DELETE FROM rate_limits WHERE expires_at < now() - interval '1 hour'`)
      .catch(() => undefined);
  }

  const result = await db.execute(sql`
    INSERT INTO rate_limits (key, count, expires_at)
    VALUES (${bucketKey}, 1, ${new Date(resetAt).toISOString()}::timestamp)
    ON CONFLICT (key) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count
  `);
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows || [];
  const first = rows[0] as { count?: number | string } | undefined;
  const count = Number(first?.count ?? 1);

  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetAt,
  };
}

/**
 * Enforce several distributed limits at once. Callers pass target-based
 * buckets (email, phone, token hash, account id) plus an endpoint-wide
 * `*-global` bucket so the whole endpoint is capped regardless of how many
 * targets or IPs an attacker rotates through.
 */
export async function enforceRateLimits(specs: RateLimitSpec[]): Promise<RateLimitDecision> {
  let blocked: { name: string; resetAt: number } | null = null;

  for (const spec of specs) {
    const result = await consumeRateLimit(spec.name, spec.target, spec.max, spec.windowMs);
    if (!result.allowed && !blocked) {
      blocked = { name: spec.name, resetAt: result.resetAt };
    }
  }

  if (!blocked) return { allowed: true, retryAfterSeconds: 0 };
  return {
    allowed: false,
    blockedBy: blocked.name,
    retryAfterSeconds: Math.max(1, Math.ceil((blocked.resetAt - Date.now()) / 1000)),
  };
}

/** Build standard per-source-IP and endpoint-wide guard buckets. */
export function standardLimitSpecs(params: {
  action: string;
  ip: string;
  ipMax: number;
  windowMs: number;
  globalMax: number;
  targets?: Array<{ name: string; target: string; max: number }>;
}): RateLimitSpec[] {
  const specs: RateLimitSpec[] = [];
  for (const target of params.targets || []) {
    if (!target.target) continue;
    specs.push({
      name: `${params.action}-${target.name}`,
      target: target.target,
      max: target.max,
      windowMs: params.windowMs,
    });
  }
  specs.push({
    name: `${params.action}-ip`,
    target: params.ip,
    max: params.ipMax,
    windowMs: params.windowMs,
  });
  specs.push({
    name: `${params.action}-global`,
    target: 'global',
    max: params.globalMax,
    windowMs: params.windowMs,
  });
  return specs;
}
