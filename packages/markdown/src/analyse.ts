import { parseCitations, parseWikilinks, slugify, type CiteGroup, type WikiLink } from '@hoard/core';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { parseFrontmatter } from './frontmatter';
import type { MNode } from './mdast';
import { CITE_NODE, citationNode } from './plugins/citations';
import { WIKILINK_NODE, wikilinkLabel, wikilinkNode } from './plugins/wikilinks';
import type { Heading, ParsedNote, RenderContext } from './render-types';

export const markdownParser = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).freeze();

export interface Analysis extends ParsedNote {
  /** mdast of the body (no frontmatter node) with wikilink/citation nodes in place */
  tree: MNode;
}

const ESCAPABLE = /[!-/:-@[-`{-~]/;

/**
 * Map every char of a text node's `value` to its span in the source (`start[i]`..`end[i]`), tolerating the things the
 * parser strips: backslash escapes and indentation. Returns null when the two cannot be aligned (e.g. entities).
 */
function alignToSource(value: string, src: string): { start: Int32Array; end: Int32Array } | null {
  const start = new Int32Array(value.length);
  const end = new Int32Array(value.length);
  let s = 0;
  for (let v = 0; v < value.length; v++) {
    const c = value[v]!;
    if (src[s] === '\\' && src[s + 1] === c && ESCAPABLE.test(c)) {
      start[v] = s;
      end[v] = s + 2;
      s += 2;
      continue;
    }
    // indentation / trailing spaces the parser dropped before a line break
    while (src[s] !== c && (src[s] === ' ' || src[s] === '\t') && c !== ' ' && c !== '\t') s++;
    if (src[s] !== c) {
      if (c === '\n' && src[s] === '\r') {
        // value normalised \r\n to \n
        start[v] = s;
        end[v] = s + 2;
        s += 2;
        continue;
      }
      return null;
    }
    start[v] = s;
    end[v] = s + 1;
    s++;
  }
  return { start, end };
}

/**
 * A `[...]` that happens to match a reference definition (`[A]: http://...`) becomes a linkReference, which would split a
 * wikilink `[[A]]` or citation `[@A]` into pieces. Turn such nodes back into their source text so the pieces can be
 * merged and parsed as a whole. Real shortcut references that are not part of a wikilink/citation are left alone.
 */
function restoreBracketText(node: MNode, source: string): void {
  const kids = node.children;
  if (!kids) return;
  kids.forEach((k, i) => {
    if (k.type !== 'linkReference' || k.referenceType === 'full') return;
    const s = k.position?.start.offset;
    const e = k.position?.end.offset;
    if (s === undefined || e === undefined) return;
    const raw = source.slice(s, e);
    const prev = kids[i - 1];
    const next = kids[i + 1];
    const wrapped = prev?.type === 'text' && (prev.value ?? '').endsWith('[') && next?.type === 'text' && (next.value ?? '').startsWith(']');
    if (wrapped || parseCitations(raw).length > 0) {
      kids[i] = { type: 'text', value: raw, position: k.position as MNode['position'] };
    }
  });
}

function mergeAdjacentText(node: MNode): void {
  const kids = node.children;
  if (!kids || kids.length < 2) return;
  const out: MNode[] = [];
  for (const k of kids) {
    const prev = out[out.length - 1];
    if (prev && prev.type === 'text' && k.type === 'text' && prev.position && k.position) {
      prev.value = (prev.value ?? '') + (k.value ?? '');
      prev.position = { start: prev.position.start, end: k.position.end };
    } else out.push(k);
  }
  node.children = out;
}

interface State {
  source: string;
  bodyOffset: number;
  ctx?: RenderContext;
  links: WikiLink[];
  citations: CiteGroup[];
}

function splitText(node: MNode, st: State): MNode[] {
  const value = node.value ?? '';
  if (!value.includes('[')) return [node];
  const links = parseWikilinks(value);
  const groups = parseCitations(value);
  if (!links.length && !groups.length) return [node];

  const s0 = node.position?.start.offset;
  const e0 = node.position?.end.offset;
  const map = s0 !== undefined && e0 !== undefined ? alignToSource(value, st.source.slice(s0, e0)) : null;
  const toBody = (a: number, b: number): [number, number] => {
    if (map && s0 !== undefined) return [s0 + map.start[a]! - st.bodyOffset, s0 + map.end[b - 1]! - st.bodyOffset];
    // cannot align: report the node's span (best effort)
    const base = (s0 ?? 0) - st.bodyOffset;
    return [base + a, base + b];
  };

  type Hit = { start: number; end: number; make: () => MNode };
  const hits: Hit[] = [];
  for (const l of links) {
    const [start, end] = toBody(l.start, l.end);
    const link: WikiLink = { ...l, raw: map ? st.source.slice(start + st.bodyOffset, end + st.bodyOffset) : l.raw, start, end };
    hits.push({ start: l.start, end: l.end, make: () => (st.links.push(link), wikilinkNode(link, st.ctx)) });
  }
  for (const g of groups) {
    const [start, end] = toBody(g.start, g.end);
    const group: CiteGroup = { ...g, raw: map ? st.source.slice(start + st.bodyOffset, end + st.bodyOffset) : g.raw, start, end };
    hits.push({ start: g.start, end: g.end, make: () => (st.citations.push(group), citationNode(group, st.ctx)) });
  }
  hits.sort((a, b) => a.start - b.start);

  const out: MNode[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start < cursor) continue; // overlapping candidates: first wins
    if (h.start > cursor) out.push({ type: 'text', value: value.slice(cursor, h.start) });
    out.push(h.make());
    cursor = h.end;
  }
  if (cursor < value.length) out.push({ type: 'text', value: value.slice(cursor) });
  return out;
}

function walk(node: MNode, st: State, inLink: boolean): void {
  if (!node.children) return;
  restoreBracketText(node, st.source);
  mergeAdjacentText(node);
  const next: MNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text') {
      if (inLink) next.push(child);
      else next.push(...splitText(child, st));
      continue;
    }
    walk(child, st, inLink || child.type === 'link' || child.type === 'linkReference');
    next.push(child);
  }
  node.children = next;
}

const BLOCK_JOIN = new Set(['root', 'blockquote', 'list', 'listItem', 'table', 'footnoteDefinition']);

/** Plain text of a node: wikilinks become alias/target, citations become their citekeys. */
export function toPlain(node: MNode): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'code':
      return node.value ?? '';
    case WIKILINK_NODE: {
      const link = node.link as WikiLink;
      return link.embed ? '' : wikilinkLabel(link);
    }
    case CITE_NODE:
      return (node.group as CiteGroup).items.map((i) => i.citekey).join(' ');
    case 'break':
      return '\n';
    case 'image':
      return node.alt ?? '';
    case 'yaml':
    case 'html':
    case 'thematicBreak':
      return '';
  }
  const kids = node.children ?? [];
  if (BLOCK_JOIN.has(node.type)) return kids.map(toPlain).filter(Boolean).join('\n');
  if (node.type === 'tableRow') return kids.map(toPlain).join(' ');
  return kids.map(toPlain).join('');
}

function collectHeadings(tree: MNode): Heading[] {
  const headings: Heading[] = [];
  const seen = new Map<string, number>();
  const visit = (node: MNode) => {
    if (node.type === 'heading') {
      const text = toPlain(node).replace(/\s+/g, ' ').trim();
      const base = slugify(text) || 'section';
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const id = n === 0 ? base : `${base}-${n}`;
      node.data = { ...node.data, hProperties: { id } };
      headings.push({ depth: node.depth ?? 1, text, id });
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return headings;
}

/** Parse, extract frontmatter, locate wikilinks/citations and headings. With a RenderContext the tree is render-ready. */
export function analyse(rawSource: string, opts: { fallbackTitle?: string } | undefined, ctx?: RenderContext): Analysis {
  const source = rawSource.charCodeAt(0) === 0xfeff ? rawSource.slice(1) : rawSource;
  const tree = markdownParser.parse(source) as unknown as MNode;
  let bodyOffset = 0;
  let frontmatter: ParsedNote['frontmatter'] = {};
  let frontmatterError: string | undefined;
  const first = tree.children?.[0];
  if (first?.type === 'yaml') {
    const parsed = parseFrontmatter(first.value ?? '');
    frontmatter = parsed.frontmatter;
    frontmatterError = parsed.error;
    bodyOffset = first.position?.end.offset ?? 0;
    if (source[bodyOffset] === '\r') bodyOffset++;
    if (source[bodyOffset] === '\n') bodyOffset++;
    tree.children!.shift();
  }
  const body = source.slice(bodyOffset);

  const st: State = { source, bodyOffset, links: [], citations: [], ...(ctx ? { ctx } : {}) };
  walk(tree, st, false);
  const headings = collectHeadings(tree);

  const h1 = headings.find((h) => h.depth === 1 && h.text);
  const title = frontmatter.title || h1?.text || opts?.fallbackTitle || 'Untitled';
  const text = toPlain(tree).replace(/\n{3,}/g, '\n\n').trim();

  const result: Analysis = { frontmatter, title, body, links: st.links, citations: st.citations, headings, text, tree };
  if (frontmatterError !== undefined) result.frontmatterError = frontmatterError;
  return result;
}
