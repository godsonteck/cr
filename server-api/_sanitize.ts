/**
 * Allowlist sanitizer for the small subset of rich HTML accepted in product
 * variation descriptions. Content is rendered inside a contentEditable editor
 * in the admin app, so untrusted HTML must never be stored.
 */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'span', 'div',
]);

const DANGEROUS_BLOCK = /<(script|style|iframe|object|embed|svg|math|template|form|input|button|textarea|select|link|meta|base|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const DANGEROUS_VOID = /<(script|style|iframe|object|embed|svg|math|template|form|input|button|textarea|select|link|meta|base|noscript)\b[^>]*\/?>/gi;

export function sanitizeRichHtml(input: unknown): string {
  if (typeof input !== 'string') return '';
  let html = input.slice(0, 10_000);
  html = html.replace(DANGEROUS_BLOCK, '');
  html = html.replace(DANGEROUS_VOID, '');
  // Strip HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (match.startsWith('</')) return `</${tag}>`;
    if (tag === 'br') return '<br>';
    if (tag === 'a') {
      const hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rawAttrs || '');
      const rawHref = (hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '')
        .replace(/&amp;/g, '&')
        .trim();
      if (/^https?:\/\/[^\s"'<>]+$/i.test(rawHref)) {
        const safeHref = rawHref.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer nofollow">`;
      }
      return '<a>';
    }
    return `<${tag}>`;
  });
  return html.trim();
}
