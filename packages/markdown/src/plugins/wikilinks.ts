import { slugify, type WikiLink } from '@hoard/core';
import type { MNode } from '../mdast';
import type { RenderContext } from '../render-types';

export const WIKILINK_NODE = 'hoardWikilink';

/** Text shown for a wikilink: alias, else target, else (same-note links) the heading. */
export function wikilinkLabel(link: WikiLink): string {
  return link.alias ?? (link.target || link.heading || '');
}

function withHeading(href: string, link: WikiLink): string {
  if (!link.heading || href.includes('#')) return href;
  const slug = slugify(link.heading);
  return slug ? `${href}#${slug}` : href;
}

function anchor(link: WikiLink, href: string, exists: boolean, title?: string): MNode['data'] {
  const hProperties: Record<string, unknown> = { className: ['wikilink'], href, dataExists: exists ? 'true' : 'false' };
  if (title) hProperties.title = title;
  return { hName: 'a', hProperties, hChildren: [{ type: 'text', value: wikilinkLabel(link) }] };
}

/** Build the custom mdast node for a wikilink; with a RenderContext it also carries the hast to emit. */
export function wikilinkNode(link: WikiLink, ctx?: RenderContext): MNode {
  const node: MNode = { type: WIKILINK_NODE, link };
  if (!ctx) return node;
  if (link.embed) {
    const embed = ctx.resolveEmbed(link);
    if (embed?.kind === 'image') {
      node.data = {
        hName: 'img',
        hProperties: { className: ['embed'], src: embed.href, alt: link.target },
        hChildren: [],
      };
      return node;
    }
    if (embed) {
      node.data = anchor(link, embed.href, true);
      return node;
    }
  }
  const r = ctx.resolveWikilink(link);
  node.data = anchor(link, withHeading(r.href, link), r.exists, r.title);
  return node;
}
