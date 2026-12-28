import type { orders } from '../src/db/schema.js';
import { db } from '../src/database.js';
import { users } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { getEmailConfig, normalizeRecipients, sendEmail, type EmailSendResult } from './_email.js';
import { orderReceivedCustomerEmail, orderReceivedStoreEmail, orderStatusUpdateEmail } from './_email-templates.js';
import { logEmail, runInBackground } from './_email-log.js';

type OrderRow = typeof orders.$inferSelect;

export function orderNotificationRows(order: OrderRow) {
  return [
    ...(order.userId ? [{
      userId: order.userId || null,
      type: 'order',
      title: 'Order received',
      message: `Order #${order.orderNumber} has been received and is being prepared.`,
      actionUrl: '/account/orders',
    }] : []),
    {
      userId: null,
      type: 'order',
      title: 'New order received',
      message: `Order #${order.orderNumber} was placed and needs fulfillment review.`,
      actionUrl: '/admin?tab=orders',
    },
  ];
}

export function guestTrackingUrl(order: OrderRow): string | null {
  if (order.userId || !order.idempotencyKey) return null;
  const origin = getEmailConfig().siteUrl;
  if (!origin) return null;
  return `${origin}/order-confirmation/${encodeURIComponent(order.id)}?guestCheckoutKey=${encodeURIComponent(order.idempotencyKey)}`;
}

async function resolveOwnerEmail(order: OrderRow): Promise<string> {
  if (!order.userId) return '';
  try {
    const [owner] = await db.select({ email: users.email }).from(users).where(eq(users.id, order.userId)).limit(1);
    return normalizeRecipients(owner?.email || '')[0] || '';
  } catch (error) {
    console.error('Could not resolve order owner email:', error instanceof Error ? error.message : error);
    return '';
  }
}

async function resolveCustomerEmail(order: OrderRow, fallbackEmail?: string): Promise<string> {
  return normalizeRecipients(order.shippingAddress?.email || '')[0]
    || normalizeRecipients(fallbackEmail || '')[0]
    || await resolveOwnerEmail(order);
}

function safeCustomerName(order: OrderRow): string {
  return order.shippingAddress?.fullName || 'Customer';
}

/**
 * Send the "order received" email to the customer and the new-order alert to
 * the store. Safe to call from request handlers and Vercel `waitUntil`.
 */
export async function sendOrderConfirmationEmails(
  order: OrderRow,
  options: { fallbackEmail?: string; createdBy?: string } = {},
): Promise<{ customer: EmailSendResult | null; store: EmailSendResult | null }> {
  const config = getEmailConfig();
  if (!config.configured) {
    const skipped: EmailSendResult = { ok: false, skipped: true, error: 'Email service is not configured.' };
    return { customer: skipped, store: skipped };
  }

  const customerEmail = await resolveCustomerEmail(order, options.fallbackEmail);
  const storeEmail = normalizeRecipients(config.storeEmail)[0] || '';
  const trackingUrl = guestTrackingUrl(order);

  const customerPromise = customerEmail
    ? (async (): Promise<EmailSendResult> => {
      const { subject, html } = orderReceivedCustomerEmail({ order, trackingUrl });
      const result = await sendEmail({ to: customerEmail, subject, html });
      await logEmail({
        recipient: customerEmail,
        recipientName: safeCustomerName(order),
        subject,
        kind: 'order_confirmation',
        result,
        userId: order.userId,
        orderId: order.id,
        createdBy: options.createdBy,
        metadata: { orderNumber: order.orderNumber, paymentReference: order.paymentReference || null },
      });
      return result;
    })()
    : Promise.resolve(null);

  // Avoid emailing the store twice if the store address is also the customer.
  const storePromise = storeEmail && storeEmail !== customerEmail
    ? (async (): Promise<EmailSendResult> => {
      const { subject, html } = orderReceivedStoreEmail(order);
      const result = await sendEmail({ to: storeEmail, subject, html });
      await logEmail({
        recipient: storeEmail,
        recipientName: 'Store notifications',
        subject,
        kind: 'store_order_alert',
        result,
        orderId: order.id,
        createdBy: options.createdBy,
        metadata: { orderNumber: order.orderNumber },
      });
      return result;
    })()
    : Promise.resolve(null);

  const [customer, store] = await Promise.all([customerPromise, storePromise]);
  return { customer, store };
}

/** Fire-and-forget order confirmation used after payment confirmation. */
export function scheduleOrderConfirmationEmails(order: OrderRow, fallbackEmail?: string) {
  if (!getEmailConfig().configured) return;
  runInBackground(sendOrderConfirmationEmails(order, { fallbackEmail }), 'order_email_schedule_failed');
}

/** Send a status/delivery update email to the customer for an order. */
export async function sendOrderStatusUpdateEmail(
  order: OrderRow,
  options: { status?: string; fallbackEmail?: string; createdBy?: string } = {},
): Promise<EmailSendResult | null> {
  if (!getEmailConfig().configured) return null;

  const customerEmail = await resolveCustomerEmail(order, options.fallbackEmail);
  if (!customerEmail) return null;

  const status = options.status || order.status;
  const { subject, html } = orderStatusUpdateEmail({
    order,
    status,
    trackingUrl: guestTrackingUrl(order),
  });
  const result = await sendEmail({ to: customerEmail, subject, html });
  await logEmail({
    recipient: customerEmail,
    recipientName: safeCustomerName(order),
    subject,
    kind: 'order_update',
    result,
    userId: order.userId,
    orderId: order.id,
    createdBy: options.createdBy,
    metadata: { orderNumber: order.orderNumber, status, paymentReference: order.paymentReference || null },
  });
  return result;
}
