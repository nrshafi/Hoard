import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { analyse } from './analyse';
import { hoardSchema } from './sanitize';
import type { ParsedNote, RenderContext, RenderResult } from './render-types';

export type { Heading, ParsedNote, RenderContext, RenderResult, ResolvedCitation, ResolvedLink } from './render-types';
export { hoardSchema };
export { parseFrontmatter } from './frontmatter';

function fallbackParsed(source: string, fallbackTitle: string | undefined, error: string): ParsedNote {
  return {
    frontmatter: {}, title: fallbackTitle || 'Untitled', body: source, links: [], citations: [], headings: [],
    text: source, frontmatterError: error,
  };
}

/** Synchronous, never throws. Link and citation positions are offsets into `body`. */
export function parseNote(source: string, opts?: { fallbackTitle?: string }): ParsedNote {
  try {
    const { tree: _tree, ...parsed } = analyse(source, opts);
    return parsed;
  } catch (e) {
    return fallbackParsed(source, opts?.fallbackTitle, e instanceof Error ? e.message : String(e));
  }
}

const toHtml = unified().use(remarkRehype).use(rehypeSanitize, hoardSchema).use(rehypeStringify).freeze();

/**
 * Render a note to sanitized HTML. Wikilinks and citations are resolved through `ctx`; raw HTML in the markdown is
 * dropped; code spans and fenced code stay literal.
 */
export async function renderNote(source: string, ctx: RenderContext, opts?: { fallbackTitle?: string }): Promise<RenderResult> {
  const { tree, ...parsed } = analyse(source, opts, ctx);
  const hast = await toHtml.run(tree as never);
  const html = String(toHtml.stringify(hast as never));
  return { ...parsed, html };
}
