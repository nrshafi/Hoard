import type { RenderContext } from '../src/index';

/** A deterministic context: notes in `exists` resolve, everything else is missing; citekeys in `works` resolve. */
export function makeCtx(opts: { exists?: string[]; works?: string[] } = {}): RenderContext {
  const exists = new Set(opts.exists ?? ['A', 'Heuristics']);
  const works = new Set(opts.works ?? ['k', 'j']);
  return {
    resolveWikilink: (l) => ({ href: `/n/${encodeURIComponent(l.target)}`, exists: exists.has(l.target) }),
    resolveCitation: (_g, item) =>
      works.has(item.citekey)
        ? {
            href: item.anchorId ? `/read/${item.citekey}?a=${item.anchorId}` : `/works/${item.citekey}`,
            label: `Label ${item.citekey}${item.locator ? `, ${item.locator.label}. ${item.locator.value}` : ''}`,
            ...(item.anchorId ? { quote: `quote of ${item.anchorId}` } : {}),
          }
        : { href: `/works/${item.citekey}`, label: item.citekey, missing: true },
    resolveEmbed: (l) => (/\.(png|jpe?g|gif|webp)$/i.test(l.target) ? { href: `/f/vault/${l.target}`, kind: 'image' } : l.target.endsWith('.pdf') ? { href: `/f/vault/${l.target}`, kind: 'file' } : null),
  };
}
