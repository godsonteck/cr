import crypto from 'crypto';
import { getEmailConfig } from './_email.js';

export const PASSWORD_RESET_TTL_MINUTES = 60;
export const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;

/** Create a high-entropy, URL-safe token. Only its SHA-256 hash is stored in the database. */
export function generatePasswordResetToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashPasswordResetToken(token: string): string {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

export function buildPasswordResetUrl(
  token: string,
  siteUrl = getEmailConfig().siteUrl,
): string {
  const base = String(siteUrl || '').trim().replace(/\/+$/, '');
  if (!token || !base) return '';
  return `${base}/reset-password?token=${encodeURIComponent(token)}`;
}
