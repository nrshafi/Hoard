import type { CiteGroup } from '@hoard/core';
import type { MNode } from '../mdast';
import type { RenderContext } from '../render-types';

export const CITE_NODE = 'hoardCitation';

type HChild = { type: 'text'; value: string } | { type: 'element'; tagName: string; properties: Record<string, unknown>; children: HChild[] };

/** Build the custom mdast node for a citation group; with a RenderContext it also carries the hast to emit. */
export function citationNode(group: CiteGroup, ctx?: RenderContext): MNode {
  const node: MNode = { type: CITE_NODE, group };
  if (!ctx) return node;
  const children: HChild[] = [];
  group.items.forEach((item, i) => {
    if (i > 0) children.push({ type: 'text', value: '; ' });
    if (item.prefix) children.push({ type: 'text', value: `${item.prefix} ` });
    const r = ctx.resolveCitation(group, item);
    const properties: Record<string, unknown> = {
      className: r.missing ? ['cite', 'cite-missing'] : ['cite'],
      href: r.href,
      dataCitekey: item.citekey,
    };
    if (item.anchorId) properties.dataAnchor = item.anchorId;
    if (r.quote) properties.dataQuote = r.quote;
    const title = r.title ?? r.quote;
    if (title) properties.title = title;
    children.push({ type: 'element', tagName: 'a', properties, children: [{ type: 'text', value: r.label }] });
    if (item.suffix) children.push({ type: 'text', value: `, ${item.suffix}` });
  });
  node.data = { hName: 'span', hProperties: { className: ['cite-group'] }, hChildren: children };
  return node;
}
