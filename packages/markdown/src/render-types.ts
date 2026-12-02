import type { CiteGroup, Frontmatter, WikiLink } from '@hoard/core';

export interface Heading {
  depth: number;
  text: string;
  id: string;
}

export interface ParsedNote {
  /** frontmatter.title ?? first H1 ?? fallbackTitle ?? "Untitled" */
  frontmatter: Frontmatter;
  title: string;
  /** markdown without frontmatter */
  body: string;
  /** positions relative to `body` */
  links: WikiLink[];
  citations: CiteGroup[];
  headings: Heading[];
  /** plain text for FTS (no markup, no frontmatter) */
  text: string;
  /** set when the YAML frontmatter could not be parsed; `frontmatter` is then `{}` */
  frontmatterError?: string;
}

export interface ResolvedLink {
  href: string;
  exists: boolean;
  title?: string;
}
export interface ResolvedCitation {
  href: string;
  label: string;
  quote?: string;
  title?: string;
  missing?: boolean;
}
export interface RenderContext {
  resolveWikilink(link: WikiLink): ResolvedLink;
  resolveCitation(group: CiteGroup, item: CiteGroup['items'][number]): ResolvedCitation;
  resolveEmbed(link: WikiLink): { href: string; kind: 'image' | 'file' } | null;
  /** ![](media:<id>), unused in MVP */
  resolveMediaEmbed?(id: string): { href: string; kind: 'image' | 'video' } | null;
}
export interface RenderResult extends ParsedNote {
  html: string;
}
