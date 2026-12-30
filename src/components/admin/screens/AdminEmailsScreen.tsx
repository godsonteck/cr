import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  History,
  Loader2,
  Mail,
  MailCheck,
  Megaphone,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Send,
  ShoppingBag,
  Smartphone,
  Store,
  TestTube,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../../lib/api';
import { useAlert } from '../../../context/AlertContext';
import { useStore } from '../../../context/StoreContext';
import {
  AdminEmptyState,
  AdminMetricCard,
  AdminPageHeader,
  AdminStatusBadge,
} from '../components/AdminPrimitives';
import type {
  CampaignSchedulePayload,
  CampaignScheduleResponse,
  CampaignSendPayload,
  CampaignSendResponse,
  EmailAudienceId,
  EmailCampaignSummary,
  EmailHistoryResponse,
  EmailLogEntry,
  EmailRecurrence,
  EmailStatus,
  ScheduleControlPayload,
  ScheduleControlResponse,
  ScheduleOperation,
  SendTestEmailPayload,
} from '../../../types';

const AUDIENCES: Array<{
  id: EmailAudienceId;
  label: string;
  description: string;
}> = [
  { id: 'all', label: 'All customers', description: 'Registered accounts and past guests with an email.' },
  { id: 'customers', label: 'Registered accounts', description: 'Active customers with a store account.' },
  { id: 'buyers', label: 'Customers who ordered', description: 'Account holders with at least one order.' },
  { id: 'guests', label: 'Guest buyers', description: 'Past guests who checked out without an account.' },
  { id: 'wholesale', label: 'Wholesale accounts', description: 'Approved wholesale customers.' },
];

const KIND_LABELS: Record<string, string> = {
  order_confirmation: 'Order received',
  store_order_alert: 'Store order alert',
  order_update: 'Order update',
  welcome: 'Welcome email',
  campaign: 'Campaign',
  campaign_copy: 'Campaign copy',
  customer_message: 'Direct email',
  password_reset: 'Password reset',
  test: 'Test email',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const RECURRENCE_LABELS: Record<EmailRecurrence, string> = {
  none: 'Does not repeat',
  weekly: 'Repeats weekly',
  monthly: 'Repeats monthly',
};

const RUN_STATUS_LABELS: Record<string, string> = {
  sent: 'Sent',
  partial: 'Partly delivered',
  failed: 'Failed',
  skipped_quota: 'Skipped — monthly guard',
};

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatFullDateTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function defaultScheduleLocalValue(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function runStatusLabel(status?: string | null): string {
  if (!status) return '—';
  return RUN_STATUS_LABELS[status] || status;
}

function audienceLabel(id: string): string {
  return AUDIENCES.find(option => option.id === id)?.label || id;
}

function campaignTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'sent': return 'success';
    case 'partial': return 'warning';
    case 'failed': return 'danger';
    case 'sending': return 'info';
    case 'scheduled': return 'info';
    case 'paused': return 'warning';
    case 'cancelled': return 'neutral';
    default: return 'neutral';
  }
}

function logTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'sent': return 'success';
    case 'failed': return 'danger';
    case 'skipped': return 'warning';
    default: return 'neutral';
  }
}

function campaignStatusLabel(status: string): string {
  switch (status) {
    case 'sent': return 'Sent';
    case 'partial': return 'Partial';
    case 'failed': return 'Failed';
    case 'sending': return 'Sending';
    case 'scheduled': return 'Scheduled';
    case 'paused': return 'Paused';
    case 'cancelled': return 'Cancelled';
    default: return status;
  }
}

function escapePreviewHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function previewTextToHtml(text: string, name: string): string {
  return text
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*first[_ ]?name\s*\}\}/gi, name.split(' ')[0] || name)
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .filter(paragraph => paragraph.trim().length > 0)
    .map(paragraph => `<p style="margin:0 0 16px;line-height:1.65;color:#3f3538;font-size:15px;">${escapePreviewHtml(paragraph).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

/**
 * Mirrors the server-side campaign layout so admins can see roughly how the
 * email will look before sending. The live email also includes the store
 * footer and a signed unsubscribe link.
 */
function buildPreviewHtml(params: {
  storeName: string;
  subject: string;
  previewText: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
}): string {
  const sampleName = 'Ama';
  const displaySubject = params.subject.trim()
    ? params.subject.trim().replace(/\{\{\s*name\s*\}\}/gi, 'Ama').replace(/\{\{\s*first[_ ]?name\s*\}\}/gi, sampleName)
    : 'Your subject line will appear here';
  const body = params.message.trim()
    ? previewTextToHtml(params.message, sampleName)
    : '<p style="margin:0 0 16px;line-height:1.65;color:#9b8d90;font-size:15px;font-style:italic;">Your message will appear here. Blank lines start a new paragraph, and {{first_name}} is replaced with each customer\'s first name.</p>';
  const cta = params.ctaLabel.trim() && params.ctaUrl.trim()
    ? `<p style="margin:8px 0 0;"><a href="${escapePreviewHtml(params.ctaUrl.trim().startsWith('/') ? `https://example.com${params.ctaUrl.trim()}` : params.ctaUrl.trim())}" style="display:inline-block;padding:13px 24px;border-radius:12px;background:#1e1719;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">${escapePreviewHtml(params.ctaLabel.trim())}</a></p>`
    : '';
  const preheader = params.previewText.trim() || displaySubject;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapePreviewHtml(displaySubject)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f1ee;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapePreviewHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1ee;padding:20px 10px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #eadfd9;border-radius:18px;overflow:hidden;">
<tr><td style="background:#1e1719;padding:20px 28px;">
<p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:700;color:#ffffff;letter-spacing:0.02em;">${escapePreviewHtml(params.storeName)}</p>
<p style="margin:5px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#d9b79d;">Beauty &amp; everyday essentials</p>
</td></tr>
<tr><td style="padding:28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#3f3538;">
<h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:23px;line-height:1.3;font-weight:700;color:#1e1719;">${escapePreviewHtml(displaySubject)}</h1>
<p style="margin:0 0 16px;line-height:1.65;color:#3f3538;font-size:15px;">Hi ${sampleName},</p>
${body}
${cta}
</td></tr>
<tr><td style="padding:20px 28px;background:#faf6f3;border-top:1px solid #eadfd9;font-family:Arial,Helvetica,sans-serif;">
<p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#7d6f72;">You are receiving this update because you shop with ${escapePreviewHtml(params.storeName)}.</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#7d6f72;">${escapePreviewHtml(params.storeName)}</p>
<p style="margin:12px 0 0;font-size:11px;line-height:1.6;color:#94888b;">You are receiving this email because you created an account or placed an order with ${escapePreviewHtml(params.storeName)}. <span style="color:#8a5738;text-decoration:underline;">Unsubscribe from updates</span></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

const fieldLabel = 'mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400';

export function AdminEmailsScreen() {
  const { showAlert } = useAlert();
  const store = useStore();
  const storeName = store.storeSettings?.storeName || 'CR Cosmetics & Essentials';

  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [history, setHistory] = useState<EmailHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [audience, setAudience] = useState<EmailAudienceId>('all');
  const [subject, setSubject] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [message, setMessage] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [includeStoreCopy, setIncludeStoreCopy] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [recurrence, setRecurrence] = useState<EmailRecurrence>('none');

  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendingCampaign, setSendingCampaign] = useState(false);
  const [schedulingCampaign, setSchedulingCampaign] = useState(false);
  const [scheduleActionId, setScheduleActionId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<CampaignSendResponse | null>(null);

  const [historyTab, setHistoryTab] = useState<'campaigns' | 'logs'>('campaigns');
  const [logKind, setLogKind] = useState('all');
  const [logStatus, setLogStatus] = useState('all');

  const loadAll = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    try {
      const adminToken = localStorage.getItem('admin_auth_token');
      const [statusData, historyData] = await Promise.all([
        api.get<EmailStatus>('/emails?action=status', adminToken),
        api.get<EmailHistoryResponse>('/emails?action=history', adminToken),
      ]);
      setStatus(statusData);
      setHistory(historyData);
      setLoadError(null);
      setTestEmail(previous => (previous.trim() ? previous : (statusData.adminEmail || '')));
    } catch (err: any) {
      const text = err?.message || 'Could not load email settings.';
      setLoadError(text);
      if (!quiet) showAlert(text, 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showAlert]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!confirmOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sendingCampaign) setConfirmOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [confirmOpen, sendingCampaign]);

  const configured = Boolean(status?.configured);
  const migrationRequired = Boolean(status?.migrationRequired || history?.migrationRequired);
  const selectedCount = status ? status.audiences[audience] : 0;
  const hasCtaLabel = ctaLabel.trim().length > 0;
  const hasCtaUrl = ctaUrl.trim().length > 0;
  const composerBusy = sendingCampaign || schedulingCampaign;

  const campaignIssue = useMemo(() => {
    if (!configured) return 'Email is not connected yet. Set RESEND_API_KEY and EMAIL_FROM, then redeploy.';
    if (migrationRequired) return 'Run npm run db:push to add the email tables and scheduling columns before sending campaigns.';
    if (subject.trim().length < 3) return 'Add a subject line (at least 3 characters).';
    if (message.trim().length < 10) return 'Write your message (at least 10 characters).';
    if (hasCtaLabel && !hasCtaUrl) return 'Add a link URL for the button, or clear the button label.';
    if (!hasCtaLabel && hasCtaUrl) return 'Add a button label, or clear the button link.';
    if (selectedCount === 0) return 'No customers with an email address match this audience.';
    if (sendMode === 'schedule') {
      if (!scheduledAt) return 'Choose the date and time to send this campaign.';
      const when = new Date(scheduledAt);
      if (Number.isNaN(when.getTime())) return 'Choose a valid date and time for this campaign.';
      if (when.getTime() <= Date.now() + 60_000) return 'Choose a date and time in the future for this campaign.';
    }
    return null;
  }, [configured, migrationRequired, subject, message, hasCtaLabel, hasCtaUrl, selectedCount, sendMode, scheduledAt]);

  const testIssue = useMemo(() => {
    if (!configured) return 'Email is not connected yet.';
    if (subject.trim().length === 0) return 'Add a subject line first.';
    if (message.trim().length === 0) return 'Write a message first.';
    if (hasCtaLabel !== hasCtaUrl) return 'Add both a button label and link, or leave both empty.';
    if (!EMAIL_PATTERN.test(testEmail.trim())) return 'Enter a valid email address to receive the test.';
    return null;
  }, [configured, subject, message, hasCtaLabel, hasCtaUrl, testEmail]);

  const previewHtml = useMemo(() => buildPreviewHtml({
    storeName,
    subject,
    previewText,
    message,
    ctaLabel,
    ctaUrl,
  }), [storeName, subject, previewText, message, ctaLabel, ctaUrl]);

  const campaigns = history?.campaigns || [];
  const logs = history?.logs || [];

  const filteredLogs = useMemo(() => {
    return logs.filter(log =>
      (logKind === 'all' || log.kind === logKind)
      && (logStatus === 'all' || log.status === logStatus)
    );
  }, [logs, logKind, logStatus]);

  const logKinds = useMemo(() => {
    const present = new Set(logs.map(log => log.kind));
    Object.keys(KIND_LABELS).forEach(kind => present.add(kind));
    return Array.from(present);
  }, [logs]);

  const handleSendTest = async () => {
    if (testIssue) {
      showAlert(testIssue, 'error');
      return;
    }
    setSendingTest(true);
    try {
      const payload: SendTestEmailPayload = {
        to: testEmail.trim(),
        subject: subject.trim(),
        previewText: previewText.trim() || undefined,
        message: message.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
      };
      const result = await api.post<{ ok: boolean; id: string | null; to: string }>('/emails?action=test', payload);
      showAlert(`Test email sent to ${result.to || testEmail.trim()}. Check the inbox and spam folder.`, 'success');
      void loadAll(true);
    } catch (err: any) {
      showAlert(err?.message || 'The test email could not be sent.', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  const openCampaignConfirm = () => {
    if (campaignIssue) {
      showAlert(campaignIssue, 'error');
      return;
    }
    setConfirmOpen(true);
  };

  const handleSendCampaign = async () => {
    if (campaignIssue) {
      setConfirmOpen(false);
      showAlert(campaignIssue, 'error');
      return;
    }
    setSendingCampaign(true);
    try {
      const payload: CampaignSendPayload = {
        audience,
        subject: subject.trim(),
        previewText: previewText.trim() || undefined,
        message: message.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
        includeStoreCopy,
      };
      const result = await api.post<CampaignSendResponse>('/emails?action=campaign', payload);
      setLastResult(result);
      setConfirmOpen(false);
      const summaryParts = [`${result.sent} sent`];
      if (result.failed) summaryParts.push(`${result.failed} failed`);
      if (result.skipped) summaryParts.push(`${result.skipped} skipped`);
      const summary = summaryParts.join(', ');
      if (result.ok && result.failed === 0 && result.skipped === 0) {
        showAlert(`Campaign sent to ${result.sent} ${result.sent === 1 ? 'customer' : 'customers'}.`, 'success');
      } else if (result.ok) {
        showAlert(`Campaign finished: ${summary}. Review the failed deliveries below.`, 'warning');
      } else {
        showAlert(`Campaign could not be sent: ${summary}.`, 'error');
      }
      void loadAll(true);
    } catch (err: any) {
      setConfirmOpen(false);
      showAlert(err?.message || 'The campaign could not be sent.', 'error');
    } finally {
      setSendingCampaign(false);
    }
  };

  const handleScheduleCampaign = async () => {
    if (campaignIssue) {
      showAlert(campaignIssue, 'error');
      return;
    }
    const scheduledDate = new Date(scheduledAt);
    if (Number.isNaN(scheduledDate.getTime())) {
      showAlert('Choose a valid date and time for this campaign.', 'error');
      return;
    }
    setSchedulingCampaign(true);
    try {
      const payload: CampaignSchedulePayload = {
        audience,
        subject: subject.trim(),
        previewText: previewText.trim() || undefined,
        message: message.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
        includeStoreCopy,
        scheduledAt: scheduledDate.toISOString(),
        recurrence,
      };
      const result = await api.post<CampaignScheduleResponse>('/emails?action=schedule', payload);
      const repeatNote = result.recurrence === 'weekly'
        ? ' It will repeat every week.'
        : result.recurrence === 'monthly'
          ? ' It will repeat every month.'
          : '';
      showAlert(
        `Campaign scheduled for ${formatFullDateTime(result.nextRunAt || result.scheduledAt)}.${repeatNote} The first delivery happens on the next daily 01:00 GMT check.`,
        'success',
      );
      void loadAll(true);
    } catch (err: any) {
      showAlert(err?.message || 'The campaign could not be scheduled.', 'error');
    } finally {
      setSchedulingCampaign(false);
    }
  };

  const handleScheduleControl = async (campaign: EmailCampaignSummary, operation: ScheduleOperation) => {
    if (operation === 'cancel') {
      const recurrenceNote = campaign.recurrence !== 'none'
        ? ' This stops all future sends for this recurring campaign.'
        : '';
      if (!window.confirm(`Cancel the scheduled campaign "${campaign.subject}"?${recurrenceNote}`)) return;
    }
    setScheduleActionId(campaign.id);
    try {
      const payload: ScheduleControlPayload = { id: campaign.id, operation };
      const result = await api.post<ScheduleControlResponse>('/emails?action=schedule-control', payload);
      if (operation === 'pause') {
        showAlert('Recurring campaign paused. Resume it whenever you are ready.', 'success');
      } else if (operation === 'resume') {
        showAlert(`Recurring campaign resumed. Next send: ${formatFullDateTime(result.campaign.nextRunAt)}.`, 'success');
      } else {
        showAlert('Scheduled campaign cancelled.', 'success');
      }
      void loadAll(true);
    } catch (err: any) {
      showAlert(err?.message || 'The scheduled campaign could not be updated.', 'error');
    } finally {
      setScheduleActionId(null);
    }
  };

  const chooseSendMode = (mode: 'now' | 'schedule') => {
    setSendMode(mode);
    if (mode === 'schedule' && !scheduledAt) setScheduledAt(defaultScheduleLocalValue());
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <AdminPageHeader
          eyebrow="Marketing"
          title="Customer Emails"
          description="Send order updates, announcements and personal emails to customers with Resend."
        />
        <div className="clay-card flex items-center justify-center gap-2.5 p-12 text-sm font-semibold text-stone-500 dark:text-stone-400">
          <Loader2 className="h-5 w-5 animate-spin text-[#B27A52]" />
          Loading email center…
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Marketing"
        title="Customer Emails"
        description="Send order updates, announcements and personal emails to customers with Resend. Order confirmations, status updates and welcome emails are sent automatically."
        action={
          <button
            type="button"
            className="clay-btn-secondary"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {loadError && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <p className="font-bold">Could not load the email center</p>
            <p className="mt-0.5 text-xs leading-5">{loadError}</p>
            <button type="button" className="mt-2 text-xs font-bold underline" onClick={() => void loadAll()}>
              Try again
            </button>
          </div>
        </div>
      )}

      {status && !configured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0 space-y-1.5">
            <p className="font-bold">Resend is not configured yet</p>
            <p className="text-xs leading-5">
              Add <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/40">RESEND_API_KEY</code> and{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/40">EMAIL_FROM</code> to your
              environment variables, then redeploy. Until then, order and welcome emails are skipped.
            </p>
            <p className="text-xs leading-5">
              Testing with <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/40">onboarding@resend.dev</code>{' '}
              only delivers to your Resend account owner address. Verify your own domain in Resend to email all customers.
            </p>
          </div>
        </div>
      )}

      {migrationRequired && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <p className="font-bold">Email database tables are missing</p>
            <p className="mt-0.5 text-xs leading-5">
              Run <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/40">npm run db:push</code> against
              your database to create <code className="font-mono text-[11px]">email_campaigns</code>,{' '}
              <code className="font-mono text-[11px]">email_logs</code> and <code className="font-mono text-[11px]">email_suppressions</code>.
              Order emails keep working in the meantime.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminMetricCard
          label="Reachable customers"
          value={status ? status.audiences.all : '—'}
          detail={status ? `${status.audiences.customers} accounts · ${status.audiences.guests} guests` : 'Audience size'}
          icon={Users}
        />
        <AdminMetricCard
          label="Emails sent (30 days)"
          value={status ? status.stats.sent30d : '—'}
          detail={status ? `${status.stats.failed30d} failed deliveries` : 'Last 30 days'}
          icon={MailCheck}
          accent="green"
        />
        <AdminMetricCard
          label="Campaigns"
          value={status ? status.stats.campaigns : '—'}
          detail={status && status.stats.scheduled > 0 ? `${status.stats.scheduled} scheduled or paused` : 'All-time broadcast sends'}
          icon={Megaphone}
          accent="purple"
        />
        <AdminMetricCard
          label="Unsubscribed"
          value={status ? status.audiences.suppressed : '—'}
          detail="Excluded from campaigns"
          icon={UserPlus}
          accent="amber"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {/* ── Compose ── */}
        <section className="clay-card space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-stone-100">Compose an update</h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                Send an announcement, restock alert, promotion or general update to your customers.
              </p>
            </div>
            {status?.configured && (
              <span className="clay-badge clay-badge-success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Resend connected
              </span>
            )}
          </div>

          {/* Audience */}
          <div>
            <span className={fieldLabel}>Audience</span>
            <div className="grid gap-2 sm:grid-cols-2">
              {AUDIENCES.map(option => {
                const count = status ? status.audiences[option.id] : 0;
                const active = audience === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setAudience(option.id)}
                    className={`rounded-2xl border px-3.5 py-3 text-left transition-all ${
                      active
                        ? 'border-[#B27A52] bg-[#F7EFE9] shadow-[0_4px_14px_rgba(178,122,82,0.16)] dark:border-[#d49970] dark:bg-[#33231c]'
                        : 'border-stone-200 bg-white/60 hover:border-stone-300 dark:border-[#2e2428] dark:bg-[#201b1a] dark:hover:border-stone-600'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-stone-900 dark:text-stone-100">{option.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-[#1E1719] text-white dark:bg-[#d49970] dark:text-stone-950'
                          : 'bg-stone-100 text-stone-600 dark:bg-[#2a2024] dark:text-stone-300'
                      }`}>
                        {count}
                      </span>
                    </span>
                    <span className="mt-1 block text-[11px] leading-4 text-stone-500 dark:text-stone-400">{option.description}</span>
                  </button>
                );
              })}
            </div>
            {status && status.audiences.suppressed > 0 && (
              <p className="mt-2 text-[11px] text-stone-500 dark:text-stone-400">
                {status.audiences.suppressed} unsubscribed {status.audiences.suppressed === 1 ? 'address is' : 'addresses are'} automatically excluded.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="email-campaign-subject" className={fieldLabel}>Subject line</label>
            <input
              id="email-campaign-subject"
              className="neu-input w-full"
              value={subject}
              onChange={event => setSubject(event.target.value)}
              placeholder="e.g. New arrivals are here — plus free delivery this weekend"
              maxLength={180}
              disabled={composerBusy}
            />
            <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
              Use <code className="font-mono">{'{{first_name}}'}</code> to greet each customer by name. {subject.length}/180
            </p>
          </div>

          <div>
            <label htmlFor="email-campaign-preview" className={fieldLabel}>
              Inbox preview text <span className="font-medium normal-case tracking-normal text-stone-400">(optional)</span>
            </label>
            <input
              id="email-campaign-preview"
              className="neu-input w-full"
              value={previewText}
              onChange={event => setPreviewText(event.target.value)}
              placeholder="Short summary shown next to the subject in most inboxes"
              maxLength={250}
              disabled={composerBusy}
            />
          </div>

          <div>
            <label htmlFor="email-campaign-message" className={fieldLabel}>Message</label>
            <textarea
              id="email-campaign-message"
              className="neu-input min-h-48 w-full"
              value={message}
              onChange={event => setMessage(event.target.value)}
              placeholder={`Hi {{first_name}},\n\nWrite your update here. Leave a blank line between paragraphs.\n\nThank you for shopping with us!`}
              maxLength={15000}
              disabled={composerBusy}
            />
            <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
              A greeting is added automatically. Leave a blank line to start a new paragraph. {message.length.toLocaleString()}/15,000
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="email-campaign-cta-label" className={fieldLabel}>
                Button label <span className="font-medium normal-case tracking-normal text-stone-400">(optional)</span>
              </label>
              <input
                id="email-campaign-cta-label"
                className="neu-input w-full"
                value={ctaLabel}
                onChange={event => setCtaLabel(event.target.value)}
                placeholder="Shop the collection"
                maxLength={80}
                disabled={composerBusy}
              />
            </div>
            <div>
              <label htmlFor="email-campaign-cta-url" className={fieldLabel}>
                Button link <span className="font-medium normal-case tracking-normal text-stone-400">(optional)</span>
              </label>
              <input
                id="email-campaign-cta-url"
                className="neu-input w-full"
                value={ctaUrl}
                onChange={event => setCtaUrl(event.target.value)}
                placeholder="/shop or https://…"
                maxLength={500}
                disabled={composerBusy}
              />
            </div>
          </div>

          {/* Delivery timing */}
          <div>
            <span className={fieldLabel}>Delivery</span>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={sendMode === 'now'}
                onClick={() => chooseSendMode('now')}
                disabled={composerBusy}
                className={`rounded-2xl border px-3.5 py-3 text-left transition-all ${
                  sendMode === 'now'
                    ? 'border-[#B27A52] bg-[#F7EFE9] shadow-[0_4px_14px_rgba(178,122,82,0.16)] dark:border-[#d49970] dark:bg-[#33231c]'
                    : 'border-stone-200 bg-white/60 hover:border-stone-300 dark:border-[#2e2428] dark:bg-[#201b1a] dark:hover:border-stone-600'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                  <Send className="h-4 w-4 text-[#B27A52]" />
                  Send now
                </span>
                <span className="mt-1 block text-[11px] leading-4 text-stone-500 dark:text-stone-400">Deliver immediately after you confirm.</span>
              </button>
              <button
                type="button"
                aria-pressed={sendMode === 'schedule'}
                onClick={() => chooseSendMode('schedule')}
                disabled={composerBusy}
                className={`rounded-2xl border px-3.5 py-3 text-left transition-all ${
                  sendMode === 'schedule'
                    ? 'border-[#B27A52] bg-[#F7EFE9] shadow-[0_4px_14px_rgba(178,122,82,0.16)] dark:border-[#d49970] dark:bg-[#33231c]'
                    : 'border-stone-200 bg-white/60 hover:border-stone-300 dark:border-[#2e2428] dark:bg-[#201b1a] dark:hover:border-stone-600'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
                  <CalendarClock className="h-4 w-4 text-[#B27A52]" />
                  Schedule
                </span>
                <span className="mt-1 block text-[11px] leading-4 text-stone-500 dark:text-stone-400">Pick a future date, with optional weekly or monthly repeat.</span>
              </button>
            </div>
            {sendMode === 'schedule' && (
              <div className="mt-3 grid gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 dark:border-[#2e2428] dark:bg-[#201b1a] sm:grid-cols-2">
                <div>
                  <label htmlFor="email-campaign-scheduled-at" className={fieldLabel}>First send date &amp; time</label>
                  <input
                    id="email-campaign-scheduled-at"
                    type="datetime-local"
                    className="neu-input w-full"
                    value={scheduledAt}
                    onChange={event => setScheduledAt(event.target.value)}
                    disabled={composerBusy}
                  />
                </div>
                <div>
                  <label htmlFor="email-campaign-recurrence" className={fieldLabel}>Repeat</label>
                  <select
                    id="email-campaign-recurrence"
                    className="neu-input w-full"
                    value={recurrence}
                    onChange={event => setRecurrence(event.target.value as EmailRecurrence)}
                    disabled={composerBusy}
                  >
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Every week</option>
                    <option value="monthly">Every month</option>
                  </select>
                </div>
                <p className="flex items-start gap-1.5 text-[11px] leading-5 text-stone-500 dark:text-stone-400 sm:col-span-2">
                  <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B27A52]" />
                  Uses this device&apos;s timezone (GMT in Accra). A single daily check runs at 01:00 GMT, so delivery happens on the first run after the chosen time. Recurring campaigns continue until you pause or cancel them below; each run is capped at 1,000 recipients and the monthly guard still applies.
                </p>
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3 text-xs dark:border-[#2e2428] dark:bg-[#201b1a]">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#1E1719]"
              checked={includeStoreCopy}
              onChange={event => setIncludeStoreCopy(event.target.checked)}
              disabled={composerBusy}
            />
            <span>
              <span className="block font-bold text-stone-800 dark:text-stone-200">Also send a copy to the store inbox</span>
              <span className="mt-0.5 block text-stone-500 dark:text-stone-400">
                Sends a copy{status?.storeEmail ? ` to ${status.storeEmail}` : ''} so the team can see exactly what customers received.
              </span>
            </span>
          </label>

          {/* Test send */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 dark:border-[#2e2428] dark:bg-[#201b1a]">
            <div className="flex items-center gap-2 text-sm font-bold text-stone-900 dark:text-stone-100">
              <TestTube className="h-4 w-4 text-[#B27A52]" />
              Send yourself a test first
            </div>
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              The test is prefixed with [Test] and does not count as a campaign. Your audience of {selectedCount} {selectedCount === 1 ? 'customer' : 'customers'} will not receive it.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="email"
                aria-label="Test recipient email"
                className="neu-input min-w-0 flex-1"
                value={testEmail}
                onChange={event => setTestEmail(event.target.value)}
                placeholder="you@example.com"
                disabled={sendingTest || !configured}
              />
              <button
                type="button"
                className="clay-btn-secondary shrink-0"
                onClick={() => void handleSendTest()}
                disabled={sendingTest || !configured}
                title={testIssue || 'Send a preview to this address'}
              >
                {sendingTest ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {sendingTest ? 'Sending test…' : 'Send test'}
              </button>
            </div>
            {configured && testIssue && (subject.trim() || message.trim() || testEmail.trim()) && (
              <p className="mt-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">{testIssue}</p>
            )}
          </div>

          {/* Send */}
          <div className="flex flex-col gap-3 border-t border-stone-200 pt-5 dark:border-[#2e2428] sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xs text-[11px] leading-5 text-stone-500 dark:text-stone-400">
              {campaignIssue
                ? campaignIssue
                : sendMode === 'schedule'
                  ? `Ready to schedule for ${selectedCount} ${selectedCount === 1 ? 'customer' : 'customers'}${recurrence === 'none' ? '' : `, repeating ${recurrence === 'weekly' ? 'weekly' : 'monthly'}`}. You can pause or cancel before the next run.`
                  : `Ready to send to ${selectedCount} ${selectedCount === 1 ? 'customer' : 'customers'}. Campaigns cannot be recalled once sent.`}
            </p>
            {sendMode === 'now' ? (
              <button
                type="button"
                className="clay-btn-primary shrink-0"
                onClick={openCampaignConfirm}
                disabled={composerBusy || Boolean(campaignIssue)}
              >
                {sendingCampaign ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
                {sendingCampaign ? 'Sending…' : `Send to ${selectedCount} ${selectedCount === 1 ? 'customer' : 'customers'}`}
              </button>
            ) : (
              <button
                type="button"
                className="clay-btn-primary shrink-0"
                onClick={() => void handleScheduleCampaign()}
                disabled={composerBusy || Boolean(campaignIssue)}
              >
                {schedulingCampaign ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
                {schedulingCampaign ? 'Scheduling…' : recurrence === 'none' ? 'Schedule campaign' : 'Schedule recurring'}
              </button>
            )}
          </div>
        </section>

        {/* ── Live preview ── */}
        <section className="clay-card flex flex-col p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-stone-100">Live preview</h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                Approximate look of the email. Real emails include the store footer and unsubscribe link.
              </p>
            </div>
            <div className="neu-sunken-sm flex items-center gap-1 p-1" role="group" aria-label="Preview width">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                aria-pressed={previewDevice === 'desktop'}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  previewDevice === 'desktop'
                    ? 'bg-[#1E1719] text-white dark:bg-[#d49970] dark:text-stone-950'
                    : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                aria-pressed={previewDevice === 'mobile'}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  previewDevice === 'mobile'
                    ? 'bg-[#1E1719] text-white dark:bg-[#d49970] dark:text-stone-950'
                    : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> Mobile
              </button>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-100/80 p-3 dark:border-[#2e2428] dark:bg-[#120d0f]">
            <div className="mb-3 space-y-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-3 dark:border-[#2e2428] dark:bg-[#1a1316]">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 dark:text-stone-500">Inbox preview</p>
              <p className="text-sm font-bold text-stone-900 dark:text-stone-100">
                {subject.trim() ? subject : <span className="font-normal italic text-stone-400">Your subject line will appear here</span>}
              </p>
              <p className="line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
                {previewText.trim() || (message.trim() ? message.trim().slice(0, 140) : 'Your preview text will appear here.')}
              </p>
            </div>
            <div className={`mx-auto overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm transition-all dark:border-[#2e2428] ${previewDevice === 'mobile' ? 'max-w-[375px]' : 'w-full'}`}>
              <iframe
                title="Email preview"
                srcDoc={previewHtml}
                sandbox=""
                className="h-[540px] w-full border-0 bg-[#f6f1ee]"
              />
            </div>
          </div>
        </section>
      </div>

      {/* Last campaign result */}
      {lastResult && (
        <section className="clay-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                lastResult.ok
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
              }`}>
                {lastResult.ok ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-stone-100">
                  {lastResult.ok ? 'Campaign sent' : 'Campaign failed'}
                </h2>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                  {audienceLabel(lastResult.audience)} · {lastResult.total} {lastResult.total === 1 ? 'recipient' : 'recipients'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-stone-700 dark:hover:bg-[#2a2024] dark:hover:text-stone-200"
              onClick={() => setLastResult(null)}
              aria-label="Dismiss campaign result"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-emerald-50/70 px-3 py-2.5 dark:bg-emerald-950/25">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Sent</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">{lastResult.sent}</p>
            </div>
            <div className="rounded-xl bg-red-50/70 px-3 py-2.5 dark:bg-red-950/25">
              <p className="text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">Failed</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-red-800 dark:text-red-300">{lastResult.failed}</p>
            </div>
            <div className="rounded-xl bg-amber-50/70 px-3 py-2.5 dark:bg-amber-950/25">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Skipped</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-amber-800 dark:text-amber-300">{lastResult.skipped}</p>
            </div>
          </div>
          {lastResult.failures.length > 0 && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-900/50 dark:bg-red-950/20">
              <p className="text-xs font-bold text-red-800 dark:text-red-300">Failed deliveries</p>
              <ul className="mt-1.5 space-y-1 text-xs text-red-700 dark:text-red-300">
                {lastResult.failures.map(failure => (
                  <li key={failure.recipient} className="break-words">
                    <span className="font-semibold">{failure.recipient}</span> — {failure.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {lastResult.storeCopy && !lastResult.storeCopy.ok && (
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
              Store copy could not be sent: {lastResult.storeCopy.error || 'Unknown error'}.
            </p>
          )}
        </section>
      )}

      {/* ── History ── */}
      <section className="clay-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-stone-200 bg-stone-50/70 px-5 py-4 dark:border-[#2e2428] dark:bg-[#1a1316] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#B27A52]" />
            <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-stone-100">Email history</h2>
          </div>
          <div className="neu-sunken-sm flex items-center gap-1 self-start p-1 sm:self-auto" role="tablist" aria-label="Email history views">
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === 'campaigns'}
              onClick={() => setHistoryTab('campaigns')}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                historyTab === 'campaigns'
                  ? 'bg-[#1E1719] text-white dark:bg-[#d49970] dark:text-stone-950'
                  : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
              }`}
            >
              Campaigns ({campaigns.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={historyTab === 'logs'}
              onClick={() => setHistoryTab('logs')}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                historyTab === 'logs'
                  ? 'bg-[#1E1719] text-white dark:bg-[#d49970] dark:text-stone-950'
                  : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
              }`}
            >
              Delivery log ({logs.length})
            </button>
          </div>
        </div>

        {historyTab === 'campaigns' ? (
          campaigns.length === 0 ? (
            <div className="p-5">
              <AdminEmptyState
                title="No campaigns yet"
                description="Announcements and updates sent from the composer above will appear here with delivery totals."
                icon={Megaphone}
              />
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-[#2e2428]">
              {campaigns.map((campaign: EmailCampaignSummary) => {
                const hasRun = campaign.sentCount + campaign.failedCount + campaign.skippedCount > 0
                  || Boolean(campaign.lastRunAt)
                  || ['sent', 'partial', 'failed'].includes(campaign.status);
                const isRecurring = campaign.recurrence !== 'none';
                const canControl = campaign.status === 'scheduled' || campaign.status === 'paused';
                const actionBusy = scheduleActionId === campaign.id;
                const actionsDisabled = Boolean(scheduleActionId);
                return (
                  <div key={campaign.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-bold text-stone-900 dark:text-stone-100">{campaign.subject}</p>
                        <AdminStatusBadge label={campaignStatusLabel(campaign.status)} tone={campaignTone(campaign.status)} />
                      </div>
                      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                        {audienceLabel(campaign.audience)}
                        {campaign.createdBy ? ` · by ${campaign.createdBy}` : ''}
                        {' · '}
                        {formatDateTime(campaign.createdAt)}
                      </p>
                      {(isRecurring || campaign.scheduledAt) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400">
                          {isRecurring && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#8A5738] dark:text-[#E8B792]">
                              <Repeat className="h-3 w-3" />
                              {campaign.recurrence === 'weekly' ? 'Repeats weekly' : 'Repeats monthly'}
                            </span>
                          )}
                          {campaign.scheduledAt && (
                            <span>
                              {campaign.lastRunAt || campaign.status === 'cancelled' ? 'Started' : 'Scheduled for'}{' '}
                              {formatFullDateTime(campaign.scheduledAt)}
                            </span>
                          )}
                          {campaign.nextRunAt && (
                            <span className="font-semibold text-stone-700 dark:text-stone-300">
                              Next run: {formatFullDateTime(campaign.nextRunAt)}
                            </span>
                          )}
                          {campaign.lastRunAt && (
                            <span>
                              Last run: {formatFullDateTime(campaign.lastRunAt)}
                              {campaign.lastRunStatus ? ` · ${runStatusLabel(campaign.lastRunStatus)}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                      {campaign.lastError && (
                        <p className={`mt-1.5 break-words text-[11px] leading-5 ${
                          campaign.lastRunStatus === 'skipped_quota'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}>
                          {campaign.lastError}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 lg:items-end">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs lg:justify-end">
                        {hasRun ? (
                          <>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">{campaign.sentCount} sent</span>
                            {campaign.failedCount > 0 && (
                              <span className="font-semibold text-red-600 dark:text-red-400">{campaign.failedCount} failed</span>
                            )}
                            {campaign.skippedCount > 0 && (
                              <span className="font-semibold text-amber-700 dark:text-amber-400">{campaign.skippedCount} skipped</span>
                            )}
                            <span className="text-stone-500 dark:text-stone-400">of {campaign.totalRecipients}</span>
                          </>
                        ) : (
                          <span className="text-stone-500 dark:text-stone-400">
                            {campaign.totalRecipients} {campaign.totalRecipients === 1 ? 'recipient' : 'recipients'} · not sent yet
                          </span>
                        )}
                      </div>
                      {canControl && (
                        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                          {campaign.status === 'scheduled' && isRecurring && (
                            <button
                              type="button"
                              onClick={() => void handleScheduleControl(campaign, 'pause')}
                              disabled={actionsDisabled}
                              className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 px-2.5 py-1 text-[11px] font-bold text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 disabled:opacity-50 dark:border-[#3a2d32] dark:text-stone-300 dark:hover:bg-[#2a2024]"
                            >
                              {actionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Pause className="h-3 w-3" />}
                              Pause
                            </button>
                          )}
                          {campaign.status === 'paused' && (
                            <button
                              type="button"
                              onClick={() => void handleScheduleControl(campaign, 'resume')}
                              disabled={actionsDisabled}
                              className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 px-2.5 py-1 text-[11px] font-bold text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 disabled:opacity-50 dark:border-[#3a2d32] dark:text-stone-300 dark:hover:bg-[#2a2024]"
                            >
                              {actionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                              Resume
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleScheduleControl(campaign, 'cancel')}
                            disabled={actionsDisabled}
                            className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-2.5 py-1 text-[11px] font-bold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:text-red-300 dark:hover:bg-red-950/30"
                          >
                            {actionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div>
            <div className="flex flex-col gap-2 border-b border-stone-100 px-5 py-3 dark:border-[#2e2428] sm:flex-row sm:items-center">
              <select
                aria-label="Filter by email type"
                className="neu-input py-2 text-xs sm:w-52"
                value={logKind}
                onChange={event => setLogKind(event.target.value)}
              >
                <option value="all">All email types</option>
                {logKinds.map(kind => (
                  <option key={kind} value={kind}>{KIND_LABELS[kind] || kind}</option>
                ))}
              </select>
              <select
                aria-label="Filter by delivery status"
                className="neu-input py-2 text-xs sm:w-44"
                value={logStatus}
                onChange={event => setLogStatus(event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="sent">Sent</option>
                <option value="failed">Failed</option>
                <option value="skipped">Skipped</option>
              </select>
              <span className="text-[11px] text-stone-500 dark:text-stone-400 sm:ml-auto">
                Showing {filteredLogs.length} of the latest {logs.length} logged emails
              </span>
            </div>
            {filteredLogs.length === 0 ? (
              <div className="p-5">
                <AdminEmptyState
                  title="No emails logged yet"
                  description="Order confirmations, status updates, welcome emails, campaigns and direct customer emails will be logged here once sent."
                  icon={Mail}
                />
              </div>
            ) : (
              <div className="divide-y divide-stone-100 dark:divide-[#2e2428]">
                {filteredLogs.map((log: EmailLogEntry) => (
                  <div key={log.id} className="grid gap-2 px-5 py-3.5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)_auto] lg:items-center lg:gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{log.subject}</p>
                      <p className="mt-0.5 truncate text-xs text-stone-500 dark:text-stone-400">
                        {log.recipient}
                        {log.recipientName ? ` · ${log.recipientName}` : ''}
                      </p>
                      {log.error && (
                        <p className="mt-1 break-words text-[11px] text-red-600 dark:text-red-400">{log.error}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 font-bold text-stone-600 dark:bg-[#2a2024] dark:text-stone-300">
                        {KIND_LABELS[log.kind] || log.kind}
                      </span>
                      {log.createdBy && <span className="truncate">by {log.createdBy}</span>}
                    </div>
                    <div className="flex items-center gap-3 text-xs lg:justify-end">
                      <AdminStatusBadge label={log.status} tone={logTone(log.status)} />
                      <span className="flex items-center gap-1 whitespace-nowrap text-[11px] text-stone-500 dark:text-stone-400">
                        <Clock3 className="h-3 w-3" />
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {status && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-[11px] text-stone-500 dark:text-stone-400">
          <span className="flex items-center gap-1.5">
            <Store className="h-3.5 w-3.5" />
            Sending from: <span className="font-semibold text-stone-700 dark:text-stone-300">{status.from || 'Not set'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <ShoppingBag className="h-3.5 w-3.5" />
            Store notifications: <span className="font-semibold text-stone-700 dark:text-stone-300">{status.storeEmail || 'Not set'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5" />
            Store link: <span className="font-semibold text-stone-700 dark:text-stone-300">{status.siteUrl || 'Not set'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5" />
            Monthly guard:{' '}
            <span className="font-semibold text-stone-700 dark:text-stone-300">
              {status.stats.monthlyUsed} / {status.stats.monthlyLimit} used
            </span>
            {status.stats.monthlyRemaining === 0
              ? ' · limit reached'
              : ` · ${status.stats.monthlyRemaining} left`}
          </span>
        </div>
      )}

      {/* ── Confirm campaign modal ── */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm email campaign"
          onClick={() => { if (!sendingCampaign) setConfirmOpen(false); }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl dark:border-[#2e2428] dark:bg-[#1a1316]"
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 bg-stone-50/80 px-6 py-4 dark:border-[#2e2428] dark:bg-[#201b1a]">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F2E3D7] text-[#8A5738] dark:bg-[#3d2a22] dark:text-[#E8B792]">
                  <Megaphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                    Send to {selectedCount} {selectedCount === 1 ? 'customer' : 'customers'}?
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">This sends immediately and cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { if (!sendingCampaign) setConfirmOpen(false); }}
                disabled={composerBusy}
                className="rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-stone-700 disabled:opacity-50 dark:hover:bg-[#2a2024] dark:hover:text-stone-200"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-6 py-5 text-sm">
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3 dark:border-[#2e2428] dark:bg-[#201b1a]">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 dark:text-stone-500">Audience</p>
                <p className="mt-0.5 font-bold text-stone-900 dark:text-stone-100">{audienceLabel(audience)} · {selectedCount} {selectedCount === 1 ? 'recipient' : 'recipients'}</p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3 dark:border-[#2e2428] dark:bg-[#201b1a]">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400 dark:text-stone-500">Subject</p>
                <p className="mt-0.5 break-words font-bold text-stone-900 dark:text-stone-100">{subject.trim()}</p>
              </div>
              <p className="text-xs leading-5 text-stone-500 dark:text-stone-400">
                Unsubscribed addresses are excluded automatically. If you have not done so yet, cancel and use “Send test” to check the layout in your own inbox first.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-stone-50/80 px-6 py-4 dark:border-[#2e2428] dark:bg-[#201b1a]">
              <button
                type="button"
                className="clay-btn-secondary"
                onClick={() => setConfirmOpen(false)}
                disabled={composerBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="clay-btn-primary"
                onClick={() => void handleSendCampaign()}
                disabled={composerBusy}
              >
                {sendingCampaign ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {sendingCampaign ? 'Sending…' : `Send to ${selectedCount} ${selectedCount === 1 ? 'customer' : 'customers'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
