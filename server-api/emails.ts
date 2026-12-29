import type { VercelRequest, VercelResponse } from '@vercel/node';
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/database.js';
import { emailCampaigns, emailLogs, emailSuppressions, orders, users } from '../src/db/schema.js';
import { requireAdmin, type AuthSession } from './_auth.js';
import { checkRateLimit, getClientIp } from './_ratelimit.js';
import {
  absoluteUrl,
  buildUnsubscribeUrl,
  cleanEnv,
  getEmailConfig,
  normalizeRecipients,
  renderUnsubscribePage,
  sendBatchEmails,
  sendEmail,
  verifyUnsubscribeToken,
  type EmailConfig,
  type EmailMessage,
} from './_email.js';
import { campaignEmail, customerMessageEmail } from './_email-templates.js';
import {
  computeNextRunAfter,
  computeNextScheduledAt,
  normalizeRecurrence,
  type EmailRecurrence,
} from './_email-schedule.js';
import { isMissingEmailSchemaError, logEmail, logEmails, type EmailKind } from './_email-log.js';

const MAX_CAMPAIGN_RECIPIENTS = 1000;
const MAX_SCHEDULED_CAMPAIGNS_PER_RUN = 20;
const ADMIN_ROLES = ['Super Admin', 'Store Manager'] as const;

type AudienceId = 'all' | 'customers' | 'buyers' | 'guests' | 'wholesale';
type CampaignRow = typeof emailCampaigns.$inferSelect;

type Recipient = {
  email: string;
  name: string;
  userId: string | null;
  isGuest: boolean;
  isWholesale: boolean;
};

type AudienceData = {
  audiences: Record<AudienceId, Recipient[]>;
  suppressedCount: number;
};

type CampaignDelivery = {
  sent: number;
  failed: number;
  skipped: number;
  status: 'sent' | 'partial' | 'failed';
  failures: Array<{ recipient: string; error: string }>;
  firstError: string | null;
  storeCopy: { ok: boolean; id?: string; error?: string } | null;
};

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function adminDisplayName(auth: AuthSession): string {
  return auth.adminName || auth.name || auth.email;
}

function startOfUtcMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

async function getMonthlySentCount(periodStart: Date): Promise<number> {
  const rows = await db.select({ count: sql<number>`count(*)::int` })
    .from(emailLogs)
    .where(and(eq(emailLogs.status, 'sent'), gte(emailLogs.createdAt, periodStart)));
  return Number(rows[0]?.count || 0);
}

function extraStoreCopyCount(config: EmailConfig, recipients: Recipient[], includeStoreCopy: boolean): number {
  if (!includeStoreCopy) return 0;
  const storeEmail = normalizeRecipients(config.storeEmail)[0];
  if (!storeEmail) return 0;
  return recipients.some(recipient => recipient.email === storeEmail) ? 0 : 1;
}

function quotaExceededMessage(needed: number, used: number, limit: number): string {
  return `Monthly email guard reached: ${used} of ${limit} sends already used this month, but this campaign needs ${needed}. Wait until next month or raise EMAIL_MONTHLY_SEND_LIMIT in your environment.`;
}

function serializeCampaign(row: CampaignRow) {
  return {
    id: row.id,
    subject: row.subject,
    previewText: row.previewText,
    ctaLabel: row.ctaLabel,
    ctaUrl: row.ctaUrl,
    audience: row.audience,
    status: row.status,
    totalRecipients: row.totalRecipients,
    sentCount: row.sentCount,
    failedCount: row.failedCount,
    skippedCount: row.skippedCount,
    recurrence: normalizeRecurrence(row.recurrence),
    scheduledAt: toIso(row.scheduledAt),
    nextRunAt: toIso(row.nextRunAt),
    lastRunAt: toIso(row.lastRunAt),
    lastRunStatus: row.lastRunStatus || null,
    lastError: row.lastError || null,
    includeStoreCopy: Boolean(row.includeStoreCopy),
    createdBy: row.createdBy,
    createdAt: toIso(row.createdAt),
    completedAt: toIso(row.completedAt),
  };
}

async function loadAudienceData(): Promise<AudienceData> {
  // Keep these sequential: the shared postgres.js pool is capped at 3
  // connections, and queueing more parallel queries than that can stall
  // behind a pooled connection on serverless Postgres.
  const customerRows = await db.select({
    id: users.id,
    email: users.email,
    fullName: users.fullName,
    isActive: users.isActive,
    isWholesale: users.isWholesale,
  }).from(users);
  const guestOrderRows = await db.select({ shippingAddress: orders.shippingAddress }).from(orders).where(isNull(orders.userId));
  const suppressedRows = await db.select({ email: emailSuppressions.email }).from(emailSuppressions);
  const buyerRows = await db.selectDistinct({ userId: orders.userId }).from(orders);

  const suppressed = new Set(suppressedRows.map(row => String(row.email || '').trim().toLowerCase()));
  const buyerUserIds = new Set(buyerRows.map(row => row.userId).filter((id): id is string => Boolean(id)));
  const registeredEmails = new Set<string>();
  const activeCustomers: Recipient[] = [];

  for (const row of customerRows) {
    const email = normalizeRecipients(row.email || '')[0];
    if (!email) continue;
    registeredEmails.add(email);
    if (!row.isActive || suppressed.has(email)) continue;
    activeCustomers.push({
      email,
      name: row.fullName || '',
      userId: row.id,
      isGuest: false,
      isWholesale: Boolean(row.isWholesale),
    });
  }

  const guestMap = new Map<string, Recipient>();
  for (const row of guestOrderRows) {
    const address = row.shippingAddress;
    const email = normalizeRecipients(address?.email || '')[0];
    if (!email || suppressed.has(email) || registeredEmails.has(email)) continue;
    if (!guestMap.has(email)) {
      guestMap.set(email, {
        email,
        name: address?.fullName || '',
        userId: null,
        isGuest: true,
        isWholesale: false,
      });
    }
  }
  const guests = Array.from(guestMap.values());

  const audiences: Record<AudienceId, Recipient[]> = {
    all: [...activeCustomers, ...guests],
    customers: activeCustomers,
    buyers: activeCustomers.filter(recipient => recipient.userId && buyerUserIds.has(recipient.userId)),
    guests,
    wholesale: activeCustomers.filter(recipient => recipient.isWholesale),
  };

  return { audiences, suppressedCount: suppressed.size };
}

function parseCta(rawLabel: unknown, rawUrl: unknown): { ctaLabel?: string; ctaUrl?: string } | { error: string } {
  const label = String(rawLabel || '').trim();
  const url = String(rawUrl || '').trim();
  if (!label && !url) return {};
  if (url && !label) return { ctaLabel: 'Open the store', ctaUrl: absoluteUrl(url) };
  if (!url) return { error: 'Add a button link URL, or leave the button label empty.' };
  const resolved = absoluteUrl(url);
  try {
    const parsed = new URL(resolved);
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      return { error: 'Button link must be an https:// URL or a path such as /shop.' };
    }
    return { ctaLabel: label.slice(0, 80), ctaUrl: resolved };
  } catch {
    return { error: 'Button link must be a valid https:// URL or a path such as /shop.' };
  }
}

async function deliverCampaign(params: {
  campaign: CampaignRow;
  recipients: Recipient[];
  config: EmailConfig;
  creator: string;
  includeStoreCopy: boolean;
}): Promise<CampaignDelivery> {
  const { campaign, recipients, config, creator, includeStoreCopy } = params;
  const messages: EmailMessage[] = [];
  const subjects: string[] = [];
  for (const recipient of recipients) {
    const { subject, html } = campaignEmail({
      name: recipient.name,
      subject: campaign.subject,
      previewText: campaign.previewText,
      message: campaign.bodyText,
      ctaLabel: campaign.ctaLabel,
      ctaUrl: campaign.ctaUrl,
      unsubscribeUrl: buildUnsubscribeUrl(recipient.email),
    });
    subjects.push(subject);
    messages.push({ to: recipient.email, subject, html });
  }

  const results = await sendBatchEmails(messages);
  const sent = results.filter(result => result.ok).length;
  const failed = results.filter(result => !result.ok && !result.skipped).length;
  const skipped = results.filter(result => !result.ok && result.skipped).length;
  const status: CampaignDelivery['status'] = sent > 0 ? (failed > 0 || skipped > 0 ? 'partial' : 'sent') : 'failed';

  // The emails have already left Resend at this point; a database hiccup while
  // recording the outcome must not make the admin think nothing was sent.
  try {
    await logEmails(recipients.map((recipient, index) => ({
      recipient: recipient.email,
      recipientName: recipient.name,
      subject: subjects[index],
      kind: 'campaign' as EmailKind,
      result: results[index],
      userId: recipient.userId,
      campaignId: campaign.id,
      createdBy: creator,
    })));
  } catch (error) {
    console.error('Email campaign was sent but could not be logged:', error instanceof Error ? error.message : error);
  }

  const allFailures = recipients
    .map((recipient, index) => ({ recipient: recipient.email, result: results[index] }))
    .filter(entry => !entry.result.ok)
    .map(entry => ({ recipient: entry.recipient, error: entry.result.error || 'Unknown error' }));

  let storeCopy: CampaignDelivery['storeCopy'] = null;
  const storeEmail = normalizeRecipients(config.storeEmail)[0];
  if (includeStoreCopy && storeEmail && !recipients.some(recipient => recipient.email === storeEmail)) {
    const { subject, html } = campaignEmail({
      name: 'Store team',
      subject: `[Store copy] ${campaign.subject}`,
      previewText: campaign.previewText,
      message: campaign.bodyText,
      ctaLabel: campaign.ctaLabel,
      ctaUrl: campaign.ctaUrl,
    });
    const copyResult = await sendEmail({ to: storeEmail, subject, html });
    try {
      await logEmail({
        recipient: storeEmail,
        recipientName: 'Store copy',
        subject,
        kind: 'campaign_copy',
        result: copyResult,
        campaignId: campaign.id,
        createdBy: creator,
      });
    } catch (error) {
      console.error('Store copy log failed:', error instanceof Error ? error.message : error);
    }
    storeCopy = { ok: copyResult.ok, id: copyResult.id, error: copyResult.error };
  }

  return {
    sent,
    failed,
    skipped,
    status,
    failures: allFailures.slice(0, 10),
    firstError: allFailures[0]?.error || null,
    storeCopy,
  };
}

async function handleUnsubscribe(req: VercelRequest, res: VercelResponse, token: string, html: boolean) {
  const rateLimit = checkRateLimit(`email-unsubscribe:${getClientIp(req.headers)}`, 60, 60 * 60 * 1000);
  res.setHeader('Cache-Control', 'no-store');
  if (!rateLimit.allowed) {
    if (html) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(429).send(renderUnsubscribePage({ ok: false }));
    }
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }

  const email = verifyUnsubscribeToken(token);
  if (!email) {
    if (html) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(400).send(renderUnsubscribePage({ ok: false }));
    }
    return res.status(400).json({ error: 'This unsubscribe link is invalid or has been altered.' });
  }

  try {
    await db.insert(emailSuppressions).values({
      email,
      reason: 'unsubscribed',
      source: html ? 'email_link' : 'email_link_post',
    }).onConflictDoNothing();
  } catch (error) {
    if (isMissingEmailSchemaError(error)) {
      if (html) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(503).send(renderUnsubscribePage({ ok: false }));
      }
      return res.status(503).json({ error: 'Unsubscribe is temporarily unavailable.' });
    }
    throw error;
  }

  if (html) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(renderUnsubscribePage({ ok: true, email }));
  }
  return res.status(200).json({ success: true, email });
}

async function handleStatus(req: VercelRequest, res: VercelResponse, auth: AuthSession) {
  const config = getEmailConfig();
  const payload = {
    provider: 'resend' as const,
    configured: config.configured,
    from: config.from,
    replyTo: config.replyTo,
    storeEmail: config.storeEmail,
    siteUrl: config.siteUrl,
    adminEmail: auth.email,
    migrationRequired: false,
    audiences: { all: 0, customers: 0, buyers: 0, guests: 0, wholesale: 0, suppressed: 0 },
    stats: {
      sent30d: 0,
      failed30d: 0,
      campaigns: 0,
      scheduled: 0,
      monthlyLimit: config.monthlySendLimit,
      monthlyUsed: 0,
      monthlyRemaining: config.monthlySendLimit,
    },
  };

  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const periodStart = startOfUtcMonth();
    const audienceData = await loadAudienceData();
    const logStatsRows = await db.select({
      sent: sql<number>`count(*) filter (where ${emailLogs.status} = 'sent')::int`,
      failed: sql<number>`count(*) filter (where ${emailLogs.status} = 'failed')::int`,
    }).from(emailLogs).where(gte(emailLogs.createdAt, since));
    const monthSentRows = await db.select({ count: sql<number>`count(*)::int` }).from(emailLogs)
      .where(and(eq(emailLogs.status, 'sent'), gte(emailLogs.createdAt, periodStart)));
    const campaignStatsRows = await db.select({
      count: sql<number>`count(*)::int`,
      scheduled: sql<number>`count(*) filter (where ${emailCampaigns.status} in ('scheduled', 'paused'))::int`,
    }).from(emailCampaigns);
    const monthlyUsed = Number(monthSentRows[0]?.count || 0);
    payload.audiences = {
      all: audienceData.audiences.all.length,
      customers: audienceData.audiences.customers.length,
      buyers: audienceData.audiences.buyers.length,
      guests: audienceData.audiences.guests.length,
      wholesale: audienceData.audiences.wholesale.length,
      suppressed: audienceData.suppressedCount,
    };
    payload.stats = {
      sent30d: Number(logStatsRows[0]?.sent || 0),
      failed30d: Number(logStatsRows[0]?.failed || 0),
      campaigns: Number(campaignStatsRows[0]?.count || 0),
      scheduled: Number(campaignStatsRows[0]?.scheduled || 0),
      monthlyLimit: config.monthlySendLimit,
      monthlyUsed,
      monthlyRemaining: Math.max(0, config.monthlySendLimit - monthlyUsed),
    };
  } catch (error) {
    if (!isMissingEmailSchemaError(error)) throw error;
    payload.migrationRequired = true;
  }

  return res.status(200).json(payload);
}

async function handleHistory(req: VercelRequest, res: VercelResponse) {
  const kind = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  try {
    const conditions = [];
    if (kind) conditions.push(eq(emailLogs.kind, kind));
    if (status) conditions.push(eq(emailLogs.status, status));

    const campaignRows = await db.select().from(emailCampaigns).orderBy(desc(emailCampaigns.createdAt)).limit(25);
    const logRows = await db.select().from(emailLogs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(emailLogs.createdAt))
      .limit(100);

    return res.status(200).json({
      migrationRequired: false,
      campaigns: campaignRows.map(serializeCampaign),
      logs: logRows.map(row => ({
        id: row.id,
        campaignId: row.campaignId,
        userId: row.userId,
        orderId: row.orderId,
        recipient: row.recipient,
        recipientName: row.recipientName,
        subject: row.subject,
        kind: row.kind,
        status: row.status,
        resendId: row.resendId,
        error: row.error,
        createdBy: row.createdBy,
        createdAt: toIso(row.createdAt),
      })),
    });
  } catch (error) {
    if (!isMissingEmailSchemaError(error)) throw error;
    return res.status(200).json({ migrationRequired: true, campaigns: [], logs: [] });
  }
}

const contentSchema = z.object({
  subject: z.string().trim().min(1).max(180),
  previewText: z.string().trim().max(250).optional().default(''),
  message: z.string().trim().min(1).max(15_000),
  ctaLabel: z.string().trim().max(80).optional(),
  ctaUrl: z.string().trim().max(500).optional(),
});

const testSchema = contentSchema.extend({
  to: z.string().trim().email().optional(),
});

async function handleTest(req: VercelRequest, res: VercelResponse, auth: AuthSession, body: unknown) {
  const parsed = testSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please add a subject and message for the test email.', details: parsed.error.flatten() });
  }
  const config = getEmailConfig();
  if (!config.configured) {
    return res.status(503).json({ error: 'Resend is not configured. Set RESEND_API_KEY and EMAIL_FROM, then redeploy.' });
  }
  const recipient = normalizeRecipients(parsed.data.to || auth.email)[0];
  if (!recipient) return res.status(400).json({ error: 'A valid test recipient email is required.' });

  const cta = parseCta(parsed.data.ctaLabel, parsed.data.ctaUrl);
  if ('error' in cta) return res.status(400).json({ error: cta.error });

  const { subject, html } = campaignEmail({
    name: auth.adminName || 'there',
    subject: `[Test] ${parsed.data.subject}`,
    previewText: parsed.data.previewText,
    message: parsed.data.message,
    ctaLabel: cta.ctaLabel,
    ctaUrl: cta.ctaUrl,
    unsubscribeUrl: buildUnsubscribeUrl(recipient),
  });

  const result = await sendEmail({ to: recipient, subject, html });
  await logEmail({
    recipient,
    recipientName: adminDisplayName(auth),
    subject,
    kind: 'test',
    result,
    createdBy: adminDisplayName(auth),
  });

  if (!result.ok) {
    return res.status(result.skipped ? 400 : 502).json({ error: result.error || 'The test email could not be sent.' });
  }
  return res.status(200).json({ ok: true, id: result.id || null, to: recipient });
}

const singleSendSchema = contentSchema.extend({
  to: z.string().trim().email(),
  name: z.string().trim().max(120).optional(),
  orderId: z.string().uuid().optional(),
});

async function handleSingleSend(req: VercelRequest, res: VercelResponse, auth: AuthSession, body: unknown) {
  const parsed = singleSendSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'A valid recipient, subject, and message are required.', details: parsed.error.flatten() });
  }
  const config = getEmailConfig();
  if (!config.configured) {
    return res.status(503).json({ error: 'Resend is not configured. Set RESEND_API_KEY and EMAIL_FROM, then redeploy.' });
  }
  const recipient = normalizeRecipients(parsed.data.to)[0];
  if (!recipient) return res.status(400).json({ error: 'A valid recipient email is required.' });

  const cta = parseCta(parsed.data.ctaLabel, parsed.data.ctaUrl);
  if ('error' in cta) return res.status(400).json({ error: cta.error });

  let userId: string | null = null;
  let orderId: string | null = null;
  let recipientName = parsed.data.name?.trim() || '';
  try {
    const [user] = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.email, recipient)).limit(1);
    if (user) {
      userId = user.id;
      recipientName = recipientName || user.fullName;
    }
    if (parsed.data.orderId) {
      const [order] = await db.select({ id: orders.id, userId: orders.userId }).from(orders).where(eq(orders.id, parsed.data.orderId)).limit(1);
      if (order) {
        orderId = order.id;
        userId = userId || order.userId || null;
      }
    }
  } catch (error) {
    console.error('Email recipient lookup failed:', error instanceof Error ? error.message : error);
  }

  const { subject, html } = customerMessageEmail({
    name: recipientName,
    subject: parsed.data.subject,
    message: parsed.data.message,
    ctaLabel: parsed.data.ctaLabel,
    ctaUrl: parsed.data.ctaUrl,
  });

  const result = await sendEmail({ to: recipient, subject, html });
  await logEmail({
    recipient,
    recipientName,
    subject,
    kind: 'customer_message',
    result,
    userId,
    orderId,
    createdBy: adminDisplayName(auth),
    metadata: { orderId: orderId || undefined },
  });

  if (!result.ok) {
    return res.status(result.skipped ? 400 : 502).json({ error: result.error || 'The email could not be sent.' });
  }
  return res.status(200).json({ ok: true, id: result.id || null, to: recipient });
}

const campaignSchema = z.object({
  subject: z.string().trim().min(3).max(180),
  previewText: z.string().trim().max(250).optional().default(''),
  message: z.string().trim().min(10).max(15_000),
  ctaLabel: z.string().trim().max(80).optional(),
  ctaUrl: z.string().trim().max(500).optional(),
  audience: z.enum(['all', 'customers', 'buyers', 'guests', 'wholesale']).default('all'),
  includeStoreCopy: z.boolean().optional().default(false),
});

async function handleCampaign(req: VercelRequest, res: VercelResponse, auth: AuthSession, body: unknown) {
  const parsed = campaignSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please complete the subject and message (at least 10 characters).', details: parsed.error.flatten() });
  }
  const config = getEmailConfig();
  if (!config.configured) {
    return res.status(503).json({ error: 'Resend is not configured. Set RESEND_API_KEY and EMAIL_FROM, then redeploy.' });
  }
  const rateLimit = checkRateLimit(`email-campaign:${auth.sub}`, 10, 10 * 60 * 1000);
  if (!rateLimit.allowed) {
    return res.status(429).json({ error: 'Too many email campaigns in a short time. Please wait a few minutes and try again.' });
  }

  const cta = parseCta(parsed.data.ctaLabel, parsed.data.ctaUrl);
  if ('error' in cta) return res.status(400).json({ error: cta.error });

  const audienceData = await loadAudienceData();
  const recipients = audienceData.audiences[parsed.data.audience];
  if (recipients.length === 0) {
    return res.status(400).json({ error: 'No customers with an email address match this audience.' });
  }
  if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
    return res.status(400).json({
      error: `This audience has ${recipients.length} recipients, which is more than the ${MAX_CAMPAIGN_RECIPIENTS} emails allowed per send. Choose a smaller audience or contact us to raise the limit.`,
    });
  }

  const totalNeeded = recipients.length + extraStoreCopyCount(config, recipients, parsed.data.includeStoreCopy);
  const usedThisMonth = await getMonthlySentCount(startOfUtcMonth());
  if (totalNeeded > Math.max(0, config.monthlySendLimit - usedThisMonth)) {
    return res.status(429).json({ error: quotaExceededMessage(totalNeeded, usedThisMonth, config.monthlySendLimit) });
  }

  const creator = adminDisplayName(auth);
  const [campaign] = await db.insert(emailCampaigns).values({
    subject: parsed.data.subject,
    previewText: parsed.data.previewText || null,
    bodyText: parsed.data.message,
    ctaLabel: cta.ctaLabel || null,
    ctaUrl: cta.ctaUrl || null,
    audience: parsed.data.audience,
    status: 'sending',
    totalRecipients: recipients.length,
    includeStoreCopy: parsed.data.includeStoreCopy,
    createdBy: creator,
  }).returning();

  const delivery = await deliverCampaign({
    campaign,
    recipients,
    config,
    creator,
    includeStoreCopy: parsed.data.includeStoreCopy,
  });

  let updatedCampaign: CampaignRow | undefined;
  try {
    [updatedCampaign] = await db.update(emailCampaigns).set({
      status: delivery.status,
      sentCount: delivery.sent,
      failedCount: delivery.failed,
      skippedCount: delivery.skipped,
      completedAt: new Date(),
    }).where(eq(emailCampaigns.id, campaign.id)).returning();
  } catch (error) {
    console.error('Email campaign was sent but could not be recorded:', error instanceof Error ? error.message : error);
  }

  return res.status(200).json({
    ok: delivery.sent > 0,
    campaignId: campaign.id,
    audience: parsed.data.audience,
    total: recipients.length,
    sent: delivery.sent,
    failed: delivery.failed,
    skipped: delivery.skipped,
    status: updatedCampaign?.status || delivery.status,
    failures: delivery.failures,
    storeCopy: delivery.storeCopy,
  });
}

const scheduleSchema = campaignSchema.extend({
  scheduledAt: z.string().trim().min(1),
  recurrence: z.enum(['none', 'weekly', 'monthly']).default('none'),
});

async function handleSchedule(req: VercelRequest, res: VercelResponse, auth: AuthSession, body: unknown) {
  const parsed = scheduleSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please complete the subject, message, and schedule details.', details: parsed.error.flatten() });
  }
  const config = getEmailConfig();
  if (!config.configured) {
    return res.status(503).json({ error: 'Resend is not configured. Set RESEND_API_KEY and EMAIL_FROM, then redeploy.' });
  }
  const rateLimit = checkRateLimit(`email-campaign:${auth.sub}`, 10, 10 * 60 * 1000);
  if (!rateLimit.allowed) {
    return res.status(429).json({ error: 'Too many email campaigns in a short time. Please wait a few minutes and try again.' });
  }

  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) {
    return res.status(400).json({ error: 'Choose a valid date and time for this campaign.' });
  }
  if (scheduledAt.getTime() <= Date.now() + 60_000) {
    return res.status(400).json({ error: 'Choose a date and time in the future for this campaign.' });
  }

  const cta = parseCta(parsed.data.ctaLabel, parsed.data.ctaUrl);
  if ('error' in cta) return res.status(400).json({ error: cta.error });

  const audienceData = await loadAudienceData();
  const recipients = audienceData.audiences[parsed.data.audience];
  if (recipients.length === 0) {
    return res.status(400).json({ error: 'No customers with an email address match this audience.' });
  }
  if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
    return res.status(400).json({
      error: `This audience has ${recipients.length} recipients, which is more than the ${MAX_CAMPAIGN_RECIPIENTS} emails allowed per send. Choose a smaller audience or contact us to raise the limit.`,
    });
  }

  const recurrence: EmailRecurrence = parsed.data.recurrence;
  const creator = adminDisplayName(auth);
  const [campaign] = await db.insert(emailCampaigns).values({
    subject: parsed.data.subject,
    previewText: parsed.data.previewText || null,
    bodyText: parsed.data.message,
    ctaLabel: cta.ctaLabel || null,
    ctaUrl: cta.ctaUrl || null,
    audience: parsed.data.audience,
    status: 'scheduled',
    totalRecipients: recipients.length,
    recurrence,
    scheduledAt,
    nextRunAt: scheduledAt,
    includeStoreCopy: parsed.data.includeStoreCopy,
    createdBy: creator,
  }).returning();

  return res.status(200).json({
    ok: true,
    campaignId: campaign.id,
    audience: parsed.data.audience,
    total: recipients.length,
    status: campaign.status,
    scheduledAt: toIso(campaign.scheduledAt),
    nextRunAt: toIso(campaign.nextRunAt),
    recurrence,
  });
}

const scheduleControlSchema = z.object({
  id: z.string().uuid(),
  operation: z.enum(['pause', 'resume', 'cancel']),
});

async function handleScheduleControl(req: VercelRequest, res: VercelResponse, auth: AuthSession, body: unknown) {
  const parsed = scheduleControlSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'A valid campaign and schedule action are required.', details: parsed.error.flatten() });
  }
  const [campaign] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, parsed.data.id)).limit(1);
  if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

  const recurrence = normalizeRecurrence(campaign.recurrence);
  const operation = parsed.data.operation;

  if (operation === 'pause') {
    if (recurrence === 'none') return res.status(400).json({ error: 'Only recurring campaigns can be paused.' });
    if (campaign.status !== 'scheduled') return res.status(409).json({ error: 'Only active scheduled campaigns can be paused.' });
    const [updated] = await db.update(emailCampaigns).set({
      status: 'paused',
      nextRunAt: null,
    }).where(eq(emailCampaigns.id, campaign.id)).returning();
    return res.status(200).json({ ok: true, campaign: serializeCampaign(updated) });
  }

  if (operation === 'resume') {
    if (recurrence === 'none') return res.status(400).json({ error: 'Only recurring campaigns can be resumed.' });
    if (campaign.status !== 'paused') return res.status(409).json({ error: 'Only paused campaigns can be resumed.' });
    const anchor = campaign.scheduledAt || campaign.nextRunAt || new Date();
    const nextRunAt = computeNextRunAfter(new Date(), recurrence, anchor);
    if (!nextRunAt) return res.status(400).json({ error: 'This campaign does not have a valid repeat schedule.' });
    const [updated] = await db.update(emailCampaigns).set({
      status: 'scheduled',
      nextRunAt,
    }).where(eq(emailCampaigns.id, campaign.id)).returning();
    return res.status(200).json({ ok: true, campaign: serializeCampaign(updated) });
  }

  if (campaign.status !== 'scheduled' && campaign.status !== 'paused') {
    return res.status(409).json({ error: 'Only scheduled or paused campaigns can be cancelled.' });
  }
  const [updated] = await db.update(emailCampaigns).set({
    status: 'cancelled',
    nextRunAt: null,
    completedAt: new Date(),
  }).where(eq(emailCampaigns.id, campaign.id)).returning();
  return res.status(200).json({ ok: true, campaign: serializeCampaign(updated) });
}

function cronAuthorized(req: VercelRequest): boolean {
  const secret = cleanEnv(process.env.CRON_SECRET);
  const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  return Boolean(secret && authorization === `Bearer ${secret}`);
}

/**
 * Daily Vercel Cron target: sends only campaigns whose next_run_at is due.
 * One invocation handles all due campaigns; Resend batch calls carry up to 100
 * recipients each. When nothing is due this exits after a single indexed query.
 */
async function handleRunScheduled(req: VercelRequest, res: VercelResponse) {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });

  const summary = {
    ok: true,
    due: 0,
    processed: 0,
    emailsSent: 0,
    emailsFailed: 0,
    emailsSkipped: 0,
    campaignsFailed: 0,
    campaignsQuotaSkipped: 0,
    quota: null as null | { limit: number; used: number; remaining: number },
    results: [] as Array<{
      campaignId: string;
      subject: string;
      runStatus: string;
      sent: number;
      failed: number;
      skipped: number;
      nextRunAt: string | null;
      error: string | null;
    }>,
  };

  const config = getEmailConfig();
  if (!config.configured) {
    return res.status(200).json({ ...summary, configured: false, reason: 'Email service is not configured.' });
  }

  const now = new Date();
  const dueRows = await db.select().from(emailCampaigns)
    .where(and(
      eq(emailCampaigns.status, 'scheduled'),
      isNotNull(emailCampaigns.nextRunAt),
      lte(emailCampaigns.nextRunAt, now),
    ))
    .orderBy(asc(emailCampaigns.nextRunAt))
    .limit(MAX_SCHEDULED_CAMPAIGNS_PER_RUN);

  summary.due = dueRows.length;
  if (dueRows.length === 0) {
    return res.status(200).json({ ...summary, configured: true });
  }

  let usedThisMonth = await getMonthlySentCount(startOfUtcMonth(now));
  let audienceData: AudienceData | null = null;

  for (const due of dueRows) {
    const dueAt = due.nextRunAt as Date;
    const recurrence = normalizeRecurrence(due.recurrence);
    const anchor = due.scheduledAt || dueAt;
    const nextRunAt = recurrence === 'none' ? null : computeNextScheduledAt(dueAt, recurrence, anchor);
    const claimedAt = new Date();

    try {
      const [claimed] = await db.update(emailCampaigns).set({
        ...(recurrence === 'none'
          ? { status: 'sending', nextRunAt: null }
          : { nextRunAt }),
        lastRunAt: claimedAt,
        lastError: null,
      }).where(and(
        eq(emailCampaigns.id, due.id),
        eq(emailCampaigns.status, 'scheduled'),
        eq(emailCampaigns.nextRunAt, dueAt),
      )).returning();
      if (!claimed) continue;

      let sentCount = 0;
      let failedCount = 0;
      let skippedCount = 0;
      let runStatus: 'sent' | 'partial' | 'failed' | 'skipped_quota' = 'failed';
      let lastError: string | null = null;

      try {
        if (!audienceData) audienceData = await loadAudienceData();
        const audience = claimed.audience as AudienceId;
        const recipients = audienceData.audiences[audience];
        if (!recipients) {
          lastError = 'The selected audience is no longer valid.';
        } else if (recipients.length === 0) {
          lastError = 'No customers with an email address match this audience.';
        } else if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
          lastError = `This audience has ${recipients.length} recipients, which is more than the ${MAX_CAMPAIGN_RECIPIENTS} emails allowed per send.`;
        } else {
          const needed = recipients.length + extraStoreCopyCount(config, recipients, claimed.includeStoreCopy);
          const remaining = Math.max(0, config.monthlySendLimit - usedThisMonth);
          if (needed > remaining) {
            runStatus = 'skipped_quota';
            lastError = `Monthly email guard: ${usedThisMonth} of ${config.monthlySendLimit} sends used; ${needed} needed for this campaign. This run was skipped.`;
          } else {
            const delivery = await deliverCampaign({
              campaign: claimed,
              recipients,
              config,
              creator: claimed.createdBy || 'Scheduled email',
              includeStoreCopy: claimed.includeStoreCopy,
            });
            sentCount = delivery.sent;
            failedCount = delivery.failed;
            skippedCount = delivery.skipped;
            runStatus = delivery.status;
            lastError = delivery.firstError;
            usedThisMonth += delivery.sent + (delivery.storeCopy?.ok ? 1 : 0);
          }
        }
      } catch (error) {
        runStatus = 'failed';
        lastError = error instanceof Error ? error.message : 'The scheduled campaign could not be sent.';
      }

      const completedAt = new Date();
      const runFields = {
        sentCount,
        failedCount,
        skippedCount,
        lastRunAt: completedAt,
        lastRunStatus: runStatus,
        lastError: lastError ? lastError.slice(0, 2000) : null,
        completedAt,
      };
      if (recurrence === 'none') {
        await db.update(emailCampaigns).set({
          ...runFields,
          status: runStatus === 'skipped_quota' ? 'failed' : runStatus,
          nextRunAt: null,
        }).where(eq(emailCampaigns.id, claimed.id));
      } else {
        // Recurrence campaigns keep status 'scheduled'; nextRunAt was advanced
        // atomically in the claim above, so a retry cannot send twice.
        await db.update(emailCampaigns).set(runFields).where(eq(emailCampaigns.id, claimed.id));
      }

      summary.processed += 1;
      summary.emailsSent += sentCount;
      summary.emailsFailed += failedCount;
      summary.emailsSkipped += skippedCount;
      if (runStatus === 'failed') summary.campaignsFailed += 1;
      if (runStatus === 'skipped_quota') {
        summary.campaignsQuotaSkipped += 1;
        summary.campaignsFailed += 1;
      }
      summary.results.push({
        campaignId: claimed.id,
        subject: claimed.subject,
        runStatus,
        sent: sentCount,
        failed: failedCount,
        skipped: skippedCount,
        nextRunAt: toIso(nextRunAt),
        error: lastError,
      });
    } catch (error) {
      summary.campaignsFailed += 1;
      console.error(JSON.stringify({
        event: 'scheduled_email_run_failed',
        campaignId: due.id,
        message: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  summary.quota = {
    limit: config.monthlySendLimit,
    used: usedThisMonth,
    remaining: Math.max(0, config.monthlySendLimit - usedThisMonth),
  };

  return res.status(200).json({ ...summary, configured: true });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const { method, query, body } = req;
  const action = typeof query.action === 'string' ? query.action : '';

  try {
    // Vercel Cron target (authenticated with CRON_SECRET, no admin session).
    if (method === 'GET' && action === 'run-scheduled') {
      return await handleRunScheduled(req, res);
    }

    // Public unsubscribe links (signed, no login required).
    if (method === 'GET' && action === 'unsubscribe') {
      const token = typeof query.token === 'string' ? query.token : '';
      return await handleUnsubscribe(req, res, token, true);
    }
    if (method === 'POST' && action === 'unsubscribe') {
      const token = typeof (body as { token?: string } | undefined)?.token === 'string' ? String((body as { token?: string }).token) : '';
      return await handleUnsubscribe(req, res, token, false);
    }

    const auth = await requireAdmin(req, res, ADMIN_ROLES);
    if (!auth) return;

    if (method === 'GET') {
      if (action === 'history') return await handleHistory(req, res);
      if (action === 'status' || action === '') return await handleStatus(req, res, auth);
      return res.status(400).json({ error: 'Unknown email action' });
    }

    if (method === 'POST') {
      if (action === 'test') return await handleTest(req, res, auth, body);
      if (action === 'send') return await handleSingleSend(req, res, auth, body);
      if (action === 'campaign' || action === '') return await handleCampaign(req, res, auth, body);
      if (action === 'schedule') return await handleSchedule(req, res, auth, body);
      if (action === 'schedule-control') return await handleScheduleControl(req, res, auth, body);
      return res.status(400).json({ error: 'Unknown email action' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    if (isMissingEmailSchemaError(error)) {
      return res.status(503).json({ error: 'Email tables have not been created yet. Run `npm run db:push` to enable customer emails.' });
    }
    console.error('Emails API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
