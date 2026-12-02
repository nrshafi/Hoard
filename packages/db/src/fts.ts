/**
 * Snippet markers. FTS snippets are returned as plain text with these control characters around
 * matches instead of HTML, so callers can escape the text first and then replace the markers
 * with <mark>…</mark>.
 */
export const SNIPPET_START = '\u0001';
export const SNIPPET_END = '\u0002';

/**
 * Turn arbitrary user input into a safe FTS5 MATCH expression: every term becomes a quoted phrase
 * (so `AND`, `-foo`, `NEAR`, `col:` and stray quotes are literals). A trailing `*` on a term makes it a prefix query.
 * Terms with no letters or digits are dropped. Returns null when nothing searchable remains.
 */
export function buildMatchQuery(input: string): string | null {
  const parts: string[] = [];
  for (const raw of input.split(/\s+/)) {
    const prefix = raw.endsWith('*');
    const term = raw.replace(/["*]/g, '').trim();
    if (!/[\p{L}\p{N}]/u.test(term)) continue;
    parts.push(`"${term}"${prefix ? '*' : ''}`);
  }
  return parts.length ? parts.join(' ') : null;
}

/** Replace the snippet markers with HTML marks. Only call on text that has already been HTML-escaped. */
export function snippetToHtml(escaped: string): string {
  return escaped.replaceAll(SNIPPET_START, '<mark>').replaceAll(SNIPPET_END, '</mark>');
}
