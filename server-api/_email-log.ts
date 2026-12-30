import { waitUntil } from '@vercel/functions';
import { db } from '../src/database.js';
import { emailLogs } from '../src/db/schema.js';
import type { EmailSendResult } from './_email.js';

export type EmailKind =
  | 'order_confirmation'
  | 'store_order_alert'
  | 'order_update'
  | 'welcome'
  | 'campaign'
  | 'campaign_copy'
  | 'customer_message'
  | 'password_reset'
  | 'test';

export type EmailLogEntryInput = {
  recipient: string;
  recipientName?: string | null;
  subject: string;
  kind: EmailKind;
  result: EmailSendResult;
  userId?: string | null;
  orderId?: string | null;
  campaignId?: string | null;
  createdBy?: string | null;
  metadata?: Record<string, unknown>;
};

export function isMissingEmailSchemaError(error: unknown): boolean {
  const err = error as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const code = err?.code || err?.cause?.code;
  const message = `${err?.message || ''} ${err?.cause?.message || ''}`;
  if (code === '42P01' || code === '42703') return true;
  if (/relation "email_(logs|campaigns|suppressions)" does not exist/i.test(message)) return true;
  if (/column "?(email_opt_out|email_campaigns|email_logs|email_suppressions)/i.test(message)) return true;
  return false;
}

function toLogRow(entry: EmailLogEntryInput) {
  return {
    campaignId: entry.campaignId || null,
    userId: entry.userId || null,
    orderId: entry.orderId || null,
    recipient: entry.recipient.trim().toLowerCase().slice(0, 255),
    recipientName: entry.recipientName ? entry.recipientName.slice(0, 120) : null,
    subject: entry.subject.slice(0, 255),
    kind: entry.kind,
    status: entry.result.skipped ? 'skipped' : entry.result.ok ? 'sent' : 'failed',
    resendId: entry.result.id ? entry.result.id.slice(0, 100) : null,
    error: entry.result.ok ? null : (entry.result.error || 'Unknown error').slice(0, 2000),
    createdBy: entry.createdBy ? entry.createdBy.slice(0, 100) : null,
    metadata: entry.metadata || {},
  };
}

/** Persist an email delivery attempt. Never throws; missing tables are reported in logs only. */
export async function logEmail(entry: EmailLogEntryInput): Promise<void> {
  // Skipped sends (Resend not configured, invalid recipient) are not useful in history.
  if (entry.result.skipped) return;
  try {
    await db.insert(emailLogs).values(toLogRow(entry));
  } catch (error) {
    console.error(JSON.stringify({
      event: 'email_log_write_failed',
      kind: entry.kind,
      recipient: entry.recipient,
      message: isMissingEmailSchemaError(error) ? 'Email tables are missing. Run npm run db:push.' : (error instanceof Error ? error.message : String(error)),
    }));
  }
}

/** Persist many campaign delivery results with as few round trips as possible. */
export async function logEmails(entries: EmailLogEntryInput[]): Promise<void> {
  const rows = entries.filter(entry => !entry.result.skipped).map(toLogRow);
  if (rows.length === 0) return;
  for (let start = 0; start < rows.length; start += 100) {
    try {
      await db.insert(emailLogs).values(rows.slice(start, start + 100));
    } catch (error) {
      console.error(JSON.stringify({
        event: 'email_log_bulk_write_failed',
        count: Math.min(100, rows.length - start),
        message: isMissingEmailSchemaError(error) ? 'Email tables are missing. Run npm run db:push.' : (error instanceof Error ? error.message : String(error)),
      }));
    }
  }
}

/** Run non-blocking work on Vercel without unhandled rejections; safe outside Vercel too. */
export function runInBackground(task: Promise<unknown>, event: string): void {
  const safeTask = task.catch(error => {
    console.error(JSON.stringify({
      event,
      message: error instanceof Error ? error.message : String(error),
    }));
  });
  try {
    waitUntil(safeTask);
  } catch {
    // Local Node / test runtimes do not provide waitUntil; the promise still settles.
    void safeTask;
  }
}
