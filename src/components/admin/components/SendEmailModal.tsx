import React, { useEffect, useState } from 'react';
import { Mail, Send, X, Loader2 } from 'lucide-react';
import { api } from '../../../lib/api';
import { useAlert } from '../../../context/AlertContext';
import type { SendEmailPayload, SingleEmailResponse } from '../../../types';

interface SendEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  to: string;
  recipientName?: string;
  orderId?: string;
  orderNumber?: string;
  onSent?: () => void;
}

export const SendEmailModal: React.FC<SendEmailModalProps> = ({
  isOpen,
  onClose,
  to,
  recipientName,
  orderId,
  orderNumber,
  onSent,
}) => {
  const { showAlert } = useAlert();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSubject(orderNumber ? `About your order ${orderNumber}` : '');
    setMessage('');
    setCtaLabel('');
    setCtaUrl('');
    setError(null);
    setSending(false);
  }, [isOpen, to, orderId, orderNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, sending, onClose]);

  if (!isOpen) return null;

  const trimmedTo = to.trim();
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedTo);
  const hasCtaLabel = ctaLabel.trim().length > 0;
  const hasCtaUrl = ctaUrl.trim().length > 0;
  const ctaValid = hasCtaLabel === hasCtaUrl;
  const canSend = !sending && emailLooksValid && subject.trim().length > 0 && message.trim().length > 0 && ctaValid;

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSend) {
      if (!emailLooksValid) setError('Enter a valid customer email address.');
      else if (!subject.trim()) setError('Add a subject for the email.');
      else if (!message.trim()) setError('Write a message for the customer.');
      else if (hasCtaLabel && !hasCtaUrl) setError('Add a link URL for the button, or clear the button label.');
      else if (!hasCtaLabel && hasCtaUrl) setError('Add a button label, or clear the button link.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const payload: SendEmailPayload = {
        to: trimmedTo,
        name: recipientName?.trim() || undefined,
        orderId: orderId || undefined,
        subject: subject.trim(),
        message: message.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
      };
      const result = await api.post<SingleEmailResponse>('/emails?action=send', payload);
      showAlert(`Email sent to ${result.to || trimmedTo}.`, 'success');
      onSent?.();
      onClose();
    } catch (err: any) {
      const text = err?.message || 'The email could not be sent.';
      setError(text);
      showAlert(text, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => { if (!sending) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-label="Email customer"
    >
      <form
        onSubmit={(event) => void handleSend(event)}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl dark:border-[#2e2428] dark:bg-[#1a1316]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 bg-stone-50/80 px-6 py-4 dark:border-[#2e2428] dark:bg-[#201b1a]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F2E3D7] text-[#8A5738] dark:bg-[#3d2a22] dark:text-[#E8B792]">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">Email customer</h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Sends a branded email from the store via Resend.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="rounded-full p-1.5 text-stone-400 transition-colors hover:bg-stone-200/60 hover:text-stone-700 disabled:opacity-50 dark:hover:bg-[#2a2024] dark:hover:text-stone-200"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">To</label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm dark:border-[#2e2428] dark:bg-[#201b1a]">
              <span className="truncate font-semibold text-stone-800 dark:text-stone-200">{trimmedTo || 'No email address on file'}</span>
              {recipientName && <span className="shrink-0 text-xs text-stone-500 dark:text-stone-400">{recipientName}</span>}
            </div>
            {!trimmedTo && (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">This customer does not have an email address.</p>
            )}
          </div>

          <div>
            <label htmlFor="send-email-subject" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">Subject</label>
            <input
              id="send-email-subject"
              className="neu-input w-full"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="e.g. About your order CR-1042"
              maxLength={180}
              disabled={sending}
            />
          </div>

          <div>
            <label htmlFor="send-email-message" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">Message</label>
            <textarea
              id="send-email-message"
              className="neu-input min-h-32 w-full"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={`Write your message. It is automatically prefixed with "Hi ${(recipientName || 'there').split(' ')[0] || 'there'},".`}
              maxLength={15000}
              disabled={sending}
            />
            <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
              Blank lines start a new paragraph. The customer can reply directly to your store email.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="send-email-cta-label" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">Button label <span className="font-medium normal-case tracking-normal text-stone-400">(optional)</span></label>
              <input
                id="send-email-cta-label"
                className="neu-input w-full"
                value={ctaLabel}
                onChange={(event) => setCtaLabel(event.target.value)}
                placeholder="View your order"
                maxLength={80}
                disabled={sending}
              />
            </div>
            <div>
              <label htmlFor="send-email-cta-url" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">Button link <span className="font-medium normal-case tracking-normal text-stone-400">(optional)</span></label>
              <input
                id="send-email-cta-url"
                className="neu-input w-full"
                value={ctaUrl}
                onChange={(event) => setCtaUrl(event.target.value)}
                placeholder="/account/orders or https://…"
                maxLength={500}
                disabled={sending}
              />
            </div>
          </div>
          {hasCtaLabel !== hasCtaUrl && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
              Add both a button label and a link URL, or leave both empty.
            </p>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-stone-50/80 px-6 py-4 dark:border-[#2e2428] dark:bg-[#201b1a]">
          <button type="button" className="clay-btn-secondary" onClick={onClose} disabled={sending}>
            Cancel
          </button>
          <button type="submit" className="clay-btn-primary" disabled={sending || !trimmedTo}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? 'Sending…' : 'Send email'}
          </button>
        </div>
      </form>
    </div>
  );
};
