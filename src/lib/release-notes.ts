import { marked } from 'marked';

// Release notes come from the official GitHub releases; still strip anything executable before set:html.
export const ALLOWED_TAGS = new Set(['a','code','pre','ul','ol','li','p','h2','h3','h4','h5','h6','strong','em','b','i','del','br','hr','blockquote','table','thead','tbody','tr','th','td','img','details','summary','span','div','sup','sub']);

/** Same guarantee for the summary field: it is also third-party markdown rendered with set:html. */
export function escapeUnsafe(html: string): string {
  return html
    .replace(/<\/?(script|iframe|object|embed|style|link|meta|form)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g, (m, tag) =>
      ALLOWED_TAGS.has(String(tag).toLowerCase()) ? m : m.replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}

export function renderNotes(md: string): string {
  const html = marked.parse(md, { gfm: true, async: false }) as string;
  return html
    .replace(/<\/?(script|iframe|object|embed|style|link|meta|form)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"')
    .replace(/<a /g, '<a rel="noopener" ')
    // PR/issue references are stripped: ~7,000 of them turned the changelog into a 124k-word
    // token soup that ranked for junk queries (e.g. "tencent29490" = provider name + PR #29490).
    .replace(/<a [^>]*href="https:\/\/github\.com\/[^"]*\/(?:pull|issues)\/\d+"[^>]*>[^<]*<\/a>/gi, '')
    .replace(/\(?\s*#\d{3,6}\s*\)?/g, '')
    // Release notes quote CLI flags like --resume <title>. Markdown passes that through as a
    // real <title> element, and an unterminated RCDATA element swallows the rest of the
    // document: browsers and crawlers saw only the first 28 of 67 releases. Escape every tag
    // that is not on the allowlist so it renders as the text it was meant to be.
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g, (m, tag) =>
      ALLOWED_TAGS.has(String(tag).toLowerCase()) ? m : m.replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}

// Full release notes are rendered for releases from the last 90 days on the changelog; older
// entries keep their summary there. A date rule rather than a release count: this project ships
// several releases per week, so a count-based window collapses to days.
export const NOTES_DAYS = 90;
export const NOTES_CUTOFF = new Date(Date.now() - NOTES_DAYS * 86400 * 1000).toISOString().slice(0, 10);
