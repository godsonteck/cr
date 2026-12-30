import type { orders } from '../src/db/schema.js';
import { absoluteUrl, escapeHtml, getEmailConfig, plainTextToHtml, renderEmailLayout } from './_email.js';

export type OrderRow = typeof orders.$inferSelect;

const DEFAULT_STORE_NAME = 'CR Cosmetics & Essentials';

export function firstName(name?: string | null): string {
  const cleaned = String(name || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.split(' ')[0].slice(0, 60);
}

export function formatGhs(value: unknown): string {
  const amount = Number(value ?? 0);
  return `GHS ${(Number.isFinite(amount) ? amount : 0).toFixed(2)}`;
}

/** Replace {{name}} / {{first_name}} placeholders in campaign copy. */
export function personalizeText(text: string, name?: string | null): string {
  const fullName = String(name || '').trim() || 'Valued customer';
  const first = firstName(name) || 'there';
  return String(text || '')
    .replace(/\{\{\s*name\s*\}\}/gi, fullName)
    .replace(/\{\{\s*first[_\s]?name\s*\}\}/gi, first);
}

export function orderStatusCopy(status: string): { heading: string; message: string } {
  switch (status) {
    case 'Confirmed':
      return {
        heading: 'Your order is confirmed',
        message: 'We have received your order and confirmed the details. Our team is getting it ready for you.',
      };
    case 'Processing':
      return {
        heading: 'Your order is being prepared',
        message: 'Our team is picking and checking the items in your order. We will let you know as soon as it moves to the next step.',
      };
    case 'Packing Order':
      return {
        heading: 'Your order is being packed',
        message: 'Everything in your order is being carefully packed and prepared for dispatch.',
      };
    case 'Out for Delivery':
      return {
        heading: 'Your order is on its way',
        message: 'Your order has been handed to our delivery team and is on its way to you. Please keep your phone nearby.',
      };
    case 'Delivered':
      return {
        heading: 'Your order has been delivered',
        message: 'Your order has been delivered. Thank you for shopping with us — we hope you love everything!',
      };
    case 'Refunded':
      return {
        heading: 'Your order has been refunded',
        message: 'Your order has been marked as refunded. If you have any questions about the refund, please reply to this email or contact us on WhatsApp.',
      };
    case 'Cancelled':
      return {
        heading: 'Your order was cancelled',
        message: 'Your order has been cancelled. If this was not expected, or you would like to place a new order, please contact us and we will be happy to help.',
      };
    default:
      return {
        heading: 'Your order has been updated',
        message: `Your order status is now ${status}.`,
      };
  }
}

function deliveryMethodLabel(method: string): string {
  switch (method) {
    case 'accra-express':
      return 'Accra Express delivery';
    case 'standard-delivery':
      return 'Standard delivery';
    case 'intercity':
      return 'Intercity delivery';
    case 'store-pickup':
      return 'Store pickup';
    default:
      return String(method || 'Delivery').replace(/-/g, ' ');
  }
}

function itemsTableHtml(order: OrderRow): string {
  const rows = (order.items || []).map(item => {
    const unitPrice = Number(item.selectedVariant?.price ?? item.product?.price ?? 0);
    const variantLabel = item.selectedVariant?.name || item.selectedOption || '';
    const name = `${item.product?.name || 'Item'}${variantLabel ? ` (${variantLabel})` : ''}`;
    return `<tr>
<td style="padding:8px 0;border-bottom:1px solid #f0e8e4;font-size:14px;color:#3f3538;">${escapeHtml(name)} <span style="color:#8b7c80;">&times; ${escapeHtml(item.quantity)}</span></td>
<td align="right" style="padding:8px 0;border-bottom:1px solid #f0e8e4;font-size:14px;color:#3f3538;white-space:nowrap;">${escapeHtml(formatGhs(unitPrice * item.quantity))}</td>
</tr>`;
  }).join('');

  const discount = Number(order.discount || 0);
  const discountRow = discount > 0
    ? `<tr><td style="padding:4px 0;font-size:13px;color:#5b7a62;">Discount${order.appliedPromoCode ? ` (${escapeHtml(order.appliedPromoCode)})` : ''}</td><td align="right" style="padding:4px 0;font-size:13px;color:#5b7a62;">- ${escapeHtml(formatGhs(discount))}</td></tr>`
    : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 4px;border-collapse:collapse;">
${rows}
<tr><td style="padding:10px 0 3px;font-size:13px;color:#7d6f72;">Subtotal</td><td align="right" style="padding:10px 0 3px;font-size:13px;color:#7d6f72;">${escapeHtml(formatGhs(order.subtotal))}</td></tr>
${discountRow}
<tr><td style="padding:3px 0;font-size:13px;color:#7d6f72;">Delivery</td><td align="right" style="padding:3px 0;font-size:13px;color:#7d6f72;">${escapeHtml(formatGhs(order.shippingFee))}</td></tr>
<tr><td style="padding:10px 0 0;border-top:1px solid #eadfd9;font-size:15px;font-weight:700;color:#1e1719;">Total</td><td align="right" style="padding:10px 0 0;border-top:1px solid #eadfd9;font-size:15px;font-weight:700;color:#1e1719;">${escapeHtml(formatGhs(order.total))}</td></tr>
</table>`;
}

function orderDetailsHtml(order: OrderRow): string {
  const address = order.shippingAddress;
  const addressLine = [address?.area, address?.city].filter(Boolean).join(', ');
  const lines = [
    `<p style="margin:0 0 6px;"><strong style="color:#1e1719;">Order:</strong> ${escapeHtml(order.orderNumber)}</p>`,
    `<p style="margin:0 0 6px;"><strong style="color:#1e1719;">Delivery:</strong> ${escapeHtml(deliveryMethodLabel(order.deliveryMethod))}${addressLine ? ` &middot; ${escapeHtml(addressLine)}` : ''}</p>`,
  ];
  if (order.estimatedDeliveryTime) {
    lines.push(`<p style="margin:0 0 6px;"><strong style="color:#1e1719;">Estimated delivery:</strong> ${escapeHtml(order.estimatedDeliveryTime)}</p>`);
  }
  return `<div style="margin:20px 0 0;padding:16px 18px;border-radius:12px;background:#faf6f3;border:1px solid #eee3dc;font-size:14px;line-height:1.6;color:#5b4d50;">${lines.join('')}</div>`;
}

function riderInfoHtml(order: OrderRow): string {
  const rider = order.riderInfo || {};
  const details: string[] = [];
  if (rider.riderName) details.push(`<p style="margin:0 0 4px;"><strong style="color:#1e1719;">Rider:</strong> ${escapeHtml(rider.riderName)}</p>`);
  if (rider.riderPhone) details.push(`<p style="margin:0 0 4px;"><strong style="color:#1e1719;">Rider phone:</strong> ${escapeHtml(rider.riderPhone)}</p>`);
  if (rider.estimatedArrival) details.push(`<p style="margin:0 0 4px;"><strong style="color:#1e1719;">Arrival:</strong> ${escapeHtml(rider.estimatedArrival)}</p>`);
  if (details.length === 0) return '';
  return `<div style="margin:16px 0 0;padding:14px 18px;border-radius:12px;background:#f5f8f5;border:1px solid #dfe9df;font-size:14px;line-height:1.6;color:#41524a;">${details.join('')}</div>`;
}

export function orderReceivedCustomerEmail(params: {
  order: OrderRow;
  name?: string | null;
  trackingUrl?: string | null;
}): { subject: string; html: string } {
  const { order } = params;
  const storeName = DEFAULT_STORE_NAME;
  const name = firstName(params.name || order.shippingAddress?.fullName);
  const siteUrl = getEmailConfig().siteUrl;
  const trackingUrl = params.trackingUrl
    || (order.userId ? absoluteUrl('/account/orders', siteUrl) : '');
  const isGuest = !order.userId;

  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    `<p style="margin:0 0 16px;">Thank you for your order! We have received <strong style="color:#1e1719;">${escapeHtml(order.orderNumber)}</strong> and our team is preparing it now.</p>`,
    orderDetailsHtml(order),
    itemsTableHtml(order),
    isGuest
      ? (trackingUrl
        ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#7d6f72;">You checked out as a guest. Keep this email private — it contains your secure order-tracking link.</p>`
        : `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#7d6f72;">Keep your order number for delivery updates, or reply to this email if you need help.</p>`)
      : `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#7d6f72;">You can follow every step of your order from your account.</p>`,
  ].join('');

  return {
    subject: `Order received: ${order.orderNumber}`,
    html: renderEmailLayout({
      storeName,
      preheader: `We received order ${order.orderNumber} and are preparing it now.`,
      heading: 'Thanks for your order!',
      bodyHtml,
      ctaLabel: trackingUrl ? (isGuest ? 'Track your order' : 'View your order') : undefined,
      ctaUrl: trackingUrl || undefined,
      footerNote: 'Need help with this order? Reply to this email or message us on WhatsApp.',
    }),
  };
}

export function orderReceivedStoreEmail(order: OrderRow): { subject: string; html: string } {
  const items = (order.items || []).map(item => {
    const variantLabel = item.selectedVariant?.name || item.selectedOption || '';
    return `<li style="margin:0 0 4px;">${escapeHtml(item.product?.name || 'Item')}${variantLabel ? ` (${escapeHtml(variantLabel)})` : ''} &times; ${escapeHtml(item.quantity)}</li>`;
  }).join('');
  const bodyHtml = [
    `<p style="margin:0 0 16px;">A new order has been placed on the store.</p>`,
    `<p style="margin:0 0 8px;"><strong style="color:#1e1719;">Order:</strong> ${escapeHtml(order.orderNumber)}</p>`,
    `<p style="margin:0 0 8px;"><strong style="color:#1e1719;">Customer:</strong> ${escapeHtml(order.shippingAddress?.fullName || 'Customer')}${order.shippingAddress?.phone ? ` &middot; ${escapeHtml(order.shippingAddress.phone)}` : ''}</p>`,
    `<p style="margin:0 0 8px;"><strong style="color:#1e1719;">Total:</strong> ${escapeHtml(formatGhs(order.total))} (${escapeHtml(order.paymentMethod || 'payment')} &middot; ${escapeHtml(order.paymentStatus || 'pending')})</p>`,
    `<p style="margin:0 0 4px;"><strong style="color:#1e1719;">Items:</strong></p>`,
    `<ul style="margin:0 0 8px;padding-left:20px;font-size:14px;line-height:1.6;color:#3f3538;">${items}</ul>`,
    orderDetailsHtml(order),
  ].join('');
  return {
    subject: `New order: ${order.orderNumber}`,
    html: renderEmailLayout({
      storeName: DEFAULT_STORE_NAME,
      preheader: `New order ${order.orderNumber} for ${formatGhs(order.total)}.`,
      heading: 'New order received',
      bodyHtml,
      ctaLabel: 'Open orders in admin',
      ctaUrl: absoluteUrl('/admin?tab=orders'),
    }),
  };
}

export function orderStatusUpdateEmail(params: {
  order: OrderRow;
  status?: string | null;
  name?: string | null;
  trackingUrl?: string | null;
}): { subject: string; html: string } {
  const { order } = params;
  const status = params.status || order.status;
  const copy = orderStatusCopy(status);
  const name = firstName(params.name || order.shippingAddress?.fullName);
  const siteUrl = getEmailConfig().siteUrl;
  const isGuest = !order.userId;
  const trackingUrl = params.trackingUrl
    || (order.userId ? absoluteUrl('/account/orders', siteUrl) : '');

  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    `<p style="margin:0 0 16px;">${escapeHtml(copy.message)}</p>`,
    `<p style="margin:0 0 16px;font-size:15px;">Order <strong style="color:#1e1719;">${escapeHtml(order.orderNumber)}</strong> is now <strong style="color:#8a5738;">${escapeHtml(status)}</strong>.</p>`,
    orderDetailsHtml(order),
    riderInfoHtml(order),
    itemsTableHtml(order),
    isGuest && trackingUrl
      ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#7d6f72;">Keep this email private — it contains your secure order-tracking link.</p>`
      : '',
  ].join('');

  return {
    subject: `Order update: ${order.orderNumber} is now ${status}`,
    html: renderEmailLayout({
      storeName: DEFAULT_STORE_NAME,
      preheader: `${copy.heading} — order ${order.orderNumber}.`,
      heading: copy.heading,
      bodyHtml,
      ctaLabel: trackingUrl ? (isGuest ? 'Track your order' : 'View your order') : undefined,
      ctaUrl: trackingUrl || undefined,
      footerNote: 'Questions about your delivery? Reply to this email or message us on WhatsApp.',
    }),
  };
}

export function welcomeEmail(params: {
  name?: string | null;
}): { subject: string; html: string } {
  const name = firstName(params.name);
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    `<p style="margin:0 0 16px;">Welcome to ${escapeHtml(DEFAULT_STORE_NAME)}! Your customer account is ready.</p>`,
    `<p style="margin:0 0 16px;">You can now shop our beauty and everyday essentials, track your orders, save your favourite items, and check out faster with saved delivery details.</p>`,
    `<p style="margin:0 0 16px;">Whenever you place an order, we will email you updates as it is confirmed, packed, and sent out for delivery.</p>`,
  ].join('');
  return {
    subject: `Welcome to ${DEFAULT_STORE_NAME}`,
    html: renderEmailLayout({
      storeName: DEFAULT_STORE_NAME,
      preheader: 'Your account is ready — welcome!',
      heading: 'Welcome!',
      bodyHtml,
      ctaLabel: 'Start shopping',
      ctaUrl: absoluteUrl('/shop'),
      footerNote: 'We are happy to have you with us.',
    }),
  };
}

export function campaignEmail(params: {
  name?: string | null;
  subject: string;
  previewText?: string | null;
  message: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  unsubscribeUrl?: string | null;
  storeName?: string | null;
}): { subject: string; html: string } {
  const storeName = params.storeName || DEFAULT_STORE_NAME;
  const name = firstName(params.name);
  const subject = personalizeText(params.subject, params.name).slice(0, 200);
  const previewText = params.previewText ? personalizeText(params.previewText, params.name) : '';
  const messageHtml = plainTextToHtml(personalizeText(params.message, params.name));
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    messageHtml,
  ].join('');
  return {
    subject,
    html: renderEmailLayout({
      storeName,
      preheader: previewText || subject,
      heading: subject,
      bodyHtml,
      ctaLabel: params.ctaLabel || undefined,
      ctaUrl: params.ctaUrl || undefined,
      footerNote: `You are receiving this update because you shop with ${storeName}.`,
      unsubscribeUrl: params.unsubscribeUrl || undefined,
    }),
  };
}

export function passwordResetEmail(params: {
  name?: string | null;
  resetUrl: string;
  expiresInMinutes?: number;
}): { subject: string; html: string } {
  const name = firstName(params.name);
  const rawMinutes = Number(params.expiresInMinutes);
  const minutes = Number.isFinite(rawMinutes) && rawMinutes > 0 ? Math.floor(rawMinutes) : 60;
  const resetUrl = String(params.resetUrl || '').trim();
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    `<p style="margin:0 0 16px;">We received a request to reset the password for your ${escapeHtml(DEFAULT_STORE_NAME)} customer account.</p>`,
    `<p style="margin:0 0 16px;">Click the button below to choose a new password. This link can only be used once and expires in ${minutes} minutes.</p>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#7d6f72;">If the button does not work, copy and paste this link into your browser:<br /><span style="word-break:break-all;color:#8a5738;">${escapeHtml(resetUrl)}</span></p>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#7d6f72;">If you did not request a password reset, you can safely ignore this email. Your password will not change unless you use the link above.</p>`,
  ].join('');
  return {
    subject: `Reset your ${DEFAULT_STORE_NAME} password`,
    html: renderEmailLayout({
      storeName: DEFAULT_STORE_NAME,
      preheader: `Reset your password — this link expires in ${minutes} minutes.`,
      heading: 'Reset your password',
      bodyHtml,
      ctaLabel: 'Reset password',
      ctaUrl: resetUrl,
      footerNote: 'For your security, this link expires and can only be used once.',
    }),
  };
}

export function customerMessageEmail(params: {
  name?: string | null;
  subject: string;
  message: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  replyNote?: string | null;
}): { subject: string; html: string } {
  const name = firstName(params.name);
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(name || 'there')},</p>`,
    plainTextToHtml(params.message),
  ].join('');
  return {
    subject: params.subject,
    html: renderEmailLayout({
      storeName: DEFAULT_STORE_NAME,
      preheader: params.subject,
      heading: params.subject,
      bodyHtml,
      ctaLabel: params.ctaLabel || undefined,
      ctaUrl: params.ctaUrl || undefined,
      footerNote: params.replyNote || 'Simply reply to this email if you have any questions — we are happy to help.',
    }),
  };
}
