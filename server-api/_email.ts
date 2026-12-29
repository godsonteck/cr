import crypto from 'crypto';

const RESEND_API_URL = 'https://api.resend.com';
const RESEND_TIMEOUT_MS = 15_000;
const BATCH_SIZE = 100;
export const DEFAULT_MONTHLY_SEND_LIMIT = 2500;

export type EmailTag = { name: string; value: string };

export type EmailAttachment = {
  filename: string;
  content: string;
  contentType?: string;
};

export type EmailMessage = {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  tags?: EmailTag[];
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
  idempotencyKey?: string;
};

export type EmailSendResult = {
  ok: boolean;
  skipped?: boolean;
  id?: string;
  error?: string;
};

export type EmailConfig = {
  apiKey: string;
  from: string;
  replyTo: string;
  storeEmail: string;
  siteUrl: string;
  unsubscribeSecret: string;
  monthlySendLimit: number;
  configured: boolean;
};

/** Environment values copied from Windows shells can contain a leading BOM or stray quotes. */
export function cleanEnv(value: string | undefined | null): string {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function getEmailConfig(): EmailConfig {
  const apiKey = cleanEnv(process.env.RESEND_API_KEY);
  const from = cleanEnv(process.env.EMAIL_FROM);
  const replyTo = cleanEnv(process.env.EMAIL_REPLY_TO);
  const storeEmail = cleanEnv(process.env.STORE_NOTIFICATION_EMAIL)
    || from.match(/<([^>]+)>/)?.[1]?.trim()
    || '';
  const vercelUrl = cleanEnv(process.env.VERCEL_URL);
  const siteUrl = (
    cleanEnv(process.env.PUBLIC_SITE_URL)
    || cleanEnv(process.env.APP_URL)
    || (vercelUrl ? `https://${vercelUrl}` : '')
  ).replace(/\/+$/, '');
  const unsubscribeSecret = cleanEnv(process.env.EMAIL_UNSUBSCRIBE_SECRET)
    || cleanEnv(process.env.JWT_SECRET);
  const rawMonthlyLimit = Number(cleanEnv(process.env.EMAIL_MONTHLY_SEND_LIMIT));
  const monthlySendLimit = Number.isFinite(rawMonthlyLimit) && rawMonthlyLimit > 0
    ? Math.floor(rawMonthlyLimit)
    : DEFAULT_MONTHLY_SEND_LIMIT;

  return {
    apiKey,
    from,
    replyTo,
    storeEmail,
    siteUrl,
    unsubscribeSecret,
    monthlySendLimit,
    configured: Boolean(apiKey && from),
  };
}

export function isValidEmail(value: string): boolean {
  const email = String(value || '').trim();
  return email.length <= 254 && /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]{2,}$/.test(email);
}

export function normalizeRecipients(to: string | string[] | undefined | null): string[] {
  const raw = Array.isArray(to) ? to : to ? [to] : [];
  return Array.from(new Set(
    raw
      .map(value => String(value || '').trim().toLowerCase())
      .filter(isValidEmail),
  ));
}

function extractResendError(payload: any, status: number): string {
  if (typeof payload?.message === 'string' && payload.message.trim()) return payload.message.trim();
  if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error.trim();
  if (typeof payload?.error?.message === 'string' && payload.error.message.trim()) return payload.error.message.trim();
  return `Resend request failed with status ${status}`;
}

function buildResendPayload(message: EmailMessage, from: string, replyTo: string): Record<string, unknown> {
  const recipients = normalizeRecipients(message.to);
  const payload: Record<string, unknown> = {
    from: cleanEnv(message.from) || from,
    to: recipients,
    subject: String(message.subject || '').trim(),
  };
  if (message.html) payload.html = message.html;
  if (message.text) payload.text = message.text;
  const replyToAddress = cleanEnv(message.replyTo) || replyTo;
  if (replyToAddress) payload.reply_to = replyToAddress;
  if (message.cc?.length) payload.cc = message.cc;
  if (message.bcc?.length) payload.bcc = message.bcc;
  if (message.tags?.length) payload.tags = message.tags;
  if (message.headers && Object.keys(message.headers).length > 0) payload.headers = message.headers;
  if (message.attachments?.length) payload.attachments = message.attachments;
  return payload;
}

/**
 * Send a single transactional email through Resend's REST API.
 * Never throws: callers receive a structured result they can log or surface.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  const config = getEmailConfig();
  if (!config.configured) {
    console.warn('Email not sent: RESEND_API_KEY or EMAIL_FROM is missing.');
    return { ok: false, skipped: true, error: 'Email service is not configured. Set RESEND_API_KEY and EMAIL_FROM.' };
  }

  const recipients = normalizeRecipients(message.to);
  if (recipients.length === 0) {
    return { ok: false, skipped: true, error: 'A valid recipient email address is required.' };
  }
  if (!message.subject?.trim()) {
    return { ok: false, skipped: true, error: 'An email subject is required.' };
  }
  if (!message.html && !message.text) {
    return { ok: false, skipped: true, error: 'Email content is required.' };
  }

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    };
    if (message.idempotencyKey) headers['Idempotency-Key'] = message.idempotencyKey;

    const response = await fetch(`${RESEND_API_URL}/emails`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildResendPayload(message, config.from, config.replyTo)),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const payload = await response.json().catch(() => null) as { id?: string } | null;

    if (!response.ok) {
      const error = extractResendError(payload, response.status);
      console.error('Resend email failed:', response.status, error);
      return { ok: false, error };
    }

    return { ok: true, id: typeof payload?.id === 'string' ? payload.id : undefined };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : 'Unknown error';
    console.error('Resend email request failed:', messageText);
    return { ok: false, error: `Could not reach Resend: ${messageText}` };
  }
}

async function sendEmailChunk(
  messages: EmailMessage[],
  config: EmailConfig,
): Promise<EmailSendResult[]> {
  try {
    const response = await fetch(`${RESEND_API_URL}/emails/batch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages.map(message => buildResendPayload(message, config.from, config.replyTo))),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const payload = await response.json().catch(() => null) as { data?: Array<{ id?: string }>; message?: string } | null;
    if (!response.ok) {
      const error = extractResendError(payload, response.status);
      // A 400/422 usually means one message in the chunk is invalid. Retry each
      // message individually so a single bad address cannot block everyone else.
      if (response.status === 400 || response.status === 422) {
        const results: EmailSendResult[] = [];
        for (const message of messages) results.push(await sendEmail(message));
        return results;
      }
      return messages.map(() => ({ ok: false, error }));
    }
    const ids = Array.isArray(payload?.data) ? payload.data : [];
    return messages.map((_, index) => {
      const id = ids[index]?.id;
      return id
        ? { ok: true, id }
        : { ok: false, error: 'Resend did not return a message id for this recipient.' };
    });
  } catch (error) {
    const messageText = error instanceof Error ? error.message : 'Unknown error';
    return messages.map(() => ({ ok: false, error: `Could not reach Resend: ${messageText}` }));
  }
}

/**
 * Send many emails through Resend's batch endpoint (chunks of 100), returning
 * one result per input message in the original order.
 */
export async function sendBatchEmails(messages: EmailMessage[]): Promise<EmailSendResult[]> {
  const config = getEmailConfig();
  const results: EmailSendResult[] = new Array(messages.length);

  if (!config.configured) {
    return messages.map(() => ({
      ok: false,
      skipped: true,
      error: 'Email service is not configured. Set RESEND_API_KEY and EMAIL_FROM.',
    }));
  }

  const validIndexes: number[] = [];
  messages.forEach((message, index) => {
    const recipients = normalizeRecipients(message.to);
    if (recipients.length === 0) {
      results[index] = { ok: false, skipped: true, error: 'A valid recipient email address is required.' };
    } else if (!message.subject?.trim() || (!message.html && !message.text)) {
      results[index] = { ok: false, skipped: true, error: 'Email subject and content are required.' };
    } else {
      validIndexes.push(index);
    }
  });

  for (let start = 0; start < validIndexes.length; start += BATCH_SIZE) {
    const chunkIndexes = validIndexes.slice(start, start + BATCH_SIZE);
    const chunkMessages = chunkIndexes.map(index => messages[index]);
    const chunkResults = await sendEmailChunk(chunkMessages, config);
    chunkIndexes.forEach((messageIndex, position) => {
      results[messageIndex] = chunkResults[position] || { ok: false, error: 'Unknown batch result.' };
    });
  }

  return results;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Convert plain text (paragraphs and line breaks) into safe HTML. */
export function plainTextToHtml(text: string): string {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .filter(paragraph => paragraph.trim().length > 0)
    .map(paragraph => `<p style="margin:0 0 16px;line-height:1.65;color:#3f3538;font-size:15px;">${escapeHtml(paragraph).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

/** Build an absolute URL from a path using the configured public site URL. */
export function absoluteUrl(pathOrUrl: string, siteUrl = getEmailConfig().siteUrl): string {
  const value = String(pathOrUrl || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return siteUrl ? `${siteUrl.replace(/\/+$/, '')}${value}` : value;
  return value;
}

export type EmailLayoutOptions = {
  storeName?: string;
  preheader?: string;
  heading?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
  unsubscribeUrl?: string;
};

const DEFAULT_STORE_NAME = 'CR Cosmetics & Essentials';

/** Responsive, table-based HTML layout with inline styles for broad email-client support. */
export function renderEmailLayout(options: EmailLayoutOptions): string {
  const storeName = options.storeName || DEFAULT_STORE_NAME;
  const preheader = options.preheader ? escapeHtml(options.preheader) : '';
  const heading = options.heading ? `<h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.3;font-weight:700;color:#1e1719;">${escapeHtml(options.heading)}</h1>` : '';
  const ctaUrl = options.ctaUrl && /^(https?:\/\/|mailto:|tel:|\/(?!\/))/i.test(options.ctaUrl) ? options.ctaUrl : '';
  const cta = options.ctaLabel && ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;"><tr><td style="border-radius:12px;background:#1e1719;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(options.ctaLabel)}</a></td></tr></table>`
    : '';
  const footerNote = options.footerNote
    ? `<p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#7d6f72;">${escapeHtml(options.footerNote)}</p>`
    : '';
  const unsubscribe = options.unsubscribeUrl
    ? `<p style="margin:12px 0 0;font-size:11px;line-height:1.6;color:#94888b;">You are receiving this email because you created an account or placed an order with ${escapeHtml(storeName)}. <a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#8a5738;text-decoration:underline;">Unsubscribe from updates</a></p>`
    : '';
  const siteUrl = getEmailConfig().siteUrl;
  const siteLink = siteUrl
    ? `<a href="${escapeHtml(siteUrl)}" style="color:#8a5738;text-decoration:none;font-weight:700;">${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}</a>`
    : '';
  const logoUrl = absoluteUrl('/logo.jpeg', siteUrl);
  const hasAbsoluteLogoUrl = /^https?:\/\//i.test(logoUrl);
  const logoImg = hasAbsoluteLogoUrl
    ? `<img src="${escapeHtml(logoUrl)}" width="84" height="84" alt="${escapeHtml(storeName)} logo" style="display:block;width:84px;height:84px;border:0;outline:none;text-decoration:none;background:#000000;" />`
    : '';
  const logo = logoImg
    ? (siteUrl
      ? `<a href="${escapeHtml(siteUrl)}" style="text-decoration:none;">${logoImg}</a>`
      : logoImg)
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${escapeHtml(options.heading || storeName)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f1ee;">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1ee;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #eadfd9;border-radius:18px;overflow:hidden;">
<tr>
<td align="center" style="background:#000000;padding:24px 32px 20px;text-align:center;">
${logo ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto 12px;"><tr><td align="center">${logo}</td></tr></table>` : ''}
<p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:700;color:#ffffff;letter-spacing:0.02em;">${escapeHtml(storeName)}</p>
<p style="margin:5px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#d9b79d;">Beauty &amp; everyday essentials</p>
</td>
</tr>
<tr>
<td style="padding:32px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#3f3538;">
${heading}
${options.bodyHtml}
${cta}
</td>
</tr>
<tr>
<td style="padding:22px 32px;background:#faf6f3;border-top:1px solid #eadfd9;font-family:Arial,Helvetica,sans-serif;">
${footerNote}
<p style="margin:0 0 4px;font-size:12px;line-height:1.6;color:#7d6f72;">${escapeHtml(storeName)}${siteLink ? ` &middot; ${siteLink}` : ''}</p>
${unsubscribe}
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function createUnsubscribeToken(email: string, secret = getEmailConfig().unsubscribeSecret): string {
  const normalized = String(email || '').trim().toLowerCase();
  if (!secret) throw new Error('An unsubscribe signing secret is not configured.');
  const payload = Buffer.from(normalized, 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(normalized).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyUnsubscribeToken(token: string, secret = getEmailConfig().unsubscribeSecret): string | null {
  try {
    if (!token || !secret) return null;
    const parts = String(token).split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!payload || !signature) return null;
    const email = Buffer.from(payload, 'base64url').toString('utf8').trim().toLowerCase();
    if (!isValidEmail(email)) return null;
    const expected = crypto.createHmac('sha256', secret).update(email).digest('base64url');
    const receivedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (receivedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)) {
      return null;
    }
    return email;
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(email: string): string {
  const { siteUrl } = getEmailConfig();
  if (!siteUrl) return '';
  const token = createUnsubscribeToken(email);
  return `${siteUrl}/api/emails?action=unsubscribe&token=${encodeURIComponent(token)}`;
}

export function renderUnsubscribePage(options: {
  ok: boolean;
  email?: string;
  storeName?: string;
  siteUrl?: string;
}): string {
  const storeName = options.storeName || DEFAULT_STORE_NAME;
  const title = options.ok ? 'You have been unsubscribed' : 'This link is not valid';
  const message = options.ok
    ? `We will no longer send you promotional updates and offers${options.email ? ` at ${escapeHtml(options.email)}` : ''}. You will still receive essential order and delivery emails.`
    : 'This unsubscribe link is invalid or has been altered. Please use the link from the bottom of the email you received.';
  const siteUrl = options.siteUrl || getEmailConfig().siteUrl;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} | ${escapeHtml(storeName)}</title>
</head>
<body style="margin:0;background:#f6f1ee;font-family:Arial,Helvetica,sans-serif;color:#3f3538;">
<main style="max-width:520px;margin:48px auto;padding:0 16px;">
<section style="background:#ffffff;border:1px solid #eadfd9;border-radius:18px;padding:32px;text-align:center;">
<p style="margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:700;color:#1e1719;">${escapeHtml(storeName)}</p>
<h1 style="margin:16px 0 12px;font-size:22px;color:#1e1719;">${escapeHtml(title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.65;color:#5b4d50;">${message}</p>
${siteUrl ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(siteUrl)}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#1e1719;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">Return to the store</a></p>` : ''}
</section>
</main>
</body>
</html>`;
}
