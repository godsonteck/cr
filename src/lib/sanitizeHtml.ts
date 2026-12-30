/**
 * Client-side allowlist sanitizer for the rich-text variation editor.
 * Removes scripts, event handlers, styles, images and any other markup that
 * is not part of the small formatting subset the editor supports.
 */
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'H2', 'H3', 'UL', 'OL', 'LI', 'A', 'SPAN', 'DIV',
]);

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const element = node as HTMLElement;
  const tag = element.tagName.toUpperCase();
  const cleanedChildren = Array.from(element.childNodes)
    .map((child) => cleanNode(child, doc))
    .filter((child): child is Node => Boolean(child));

  // Drop the tag but preserve its (sanitized) text content.
  if (!ALLOWED_TAGS.has(tag)) {
    const fragment = doc.createDocumentFragment();
    cleanedChildren.forEach((child) => fragment.appendChild(child));
    return fragment;
  }

  const output = doc.createElement(tag.toLowerCase());
  if (tag === 'A') {
    const href = (element.getAttribute('href') || '').trim();
    if (/^https?:\/\/[^\s"'<>]+$/i.test(href)) {
      output.setAttribute('href', href);
      output.setAttribute('target', '_blank');
      output.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  }
  cleanedChildren.forEach((child) => output.appendChild(child));
  return output;
}

export function sanitizeRichHtml(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]*>/g, '');
  }
  // DOMParser documents are inert: scripts do not run and images do not load.
  const parsed = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const output = parsed.createElement('div');
  Array.from(parsed.body.childNodes).forEach((node) => {
    const cleaned = cleanNode(node, parsed);
    if (cleaned) output.appendChild(cleaned);
  });
  return output.innerHTML;
}

/** Plain-text version for non-rich fields. */
export function stripHtml(html: string): string {
  if (!html) return '';
  return sanitizeRichHtml(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
