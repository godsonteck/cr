/**
 * Lightweight in-memory rate limiter for Vercel serverless functions.
 *
 * Each serverless instance keeps its own map, which is sufficient to block
 * scripted brute-force attacks. For a fully distributed limit across all
 * instances, swap the store for Vercel KV / Upstash Redis.
 */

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
 * Returns `true` when the caller is allowed through, `false` when they are
 * rate-limited.
 *
 * @param key        Unique identifier for the limit bucket (e.g. IP + action).
 * @param maxRequests Maximum number of requests allowed in the window.
 * @param windowMs   Rolling window in milliseconds.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; resetAt: number } {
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
