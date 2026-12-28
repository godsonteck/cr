import { getEmailConfig, sendEmail, type EmailSendResult } from './_email.js';
import { welcomeEmail } from './_email-templates.js';
import { logEmail, runInBackground } from './_email-log.js';

export async function sendWelcomeEmail(params: {
  email: string;
  name?: string | null;
  userId?: string | null;
}): Promise<EmailSendResult> {
  if (!getEmailConfig().configured) {
    return { ok: false, skipped: true, error: 'Email service is not configured.' };
  }
  const { subject, html } = welcomeEmail({ name: params.name });
  const result = await sendEmail({ to: params.email, subject, html });
  await logEmail({
    recipient: params.email,
    recipientName: params.name,
    subject,
    kind: 'welcome',
    result,
    userId: params.userId,
  });
  return result;
}

/** Send the welcome email after the response is already on its way. */
export function scheduleWelcomeEmail(params: {
  email: string;
  name?: string | null;
  userId?: string | null;
}): void {
  if (!getEmailConfig().configured) return;
  runInBackground(sendWelcomeEmail(params), 'welcome_email_failed');
}
