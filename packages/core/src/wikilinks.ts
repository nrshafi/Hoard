export interface WikiLink {
  raw: string;
  target: string;
  heading?: string;
  alias?: string;
  embed: boolean;
  start: number;
  end: number;
}

// [[...]] or ![[...]]; the inside may not contain brackets or newlines, so an unterminated `[[` never swallows later links.
const WIKILINK = /(!?)\[\[([^\[\]\n]+)\]\]/g;

/** Parse [[Target]], [[Target#Heading]], [[Target|Alias]], [[Target#Heading|Alias]] and ![[file.png]]. `end` is exclusive. */
export function parseWikilinks(text: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of text.matchAll(WIKILINK)) {
    const inner = m[2]!;
    const pipe = inner.indexOf('|');
    const left = pipe === -1 ? inner : inner.slice(0, pipe);
    const alias = pipe === -1 ? undefined : inner.slice(pipe + 1).trim();
    const hash = left.indexOf('#');
    const target = (hash === -1 ? left : left.slice(0, hash)).trim();
    const heading = hash === -1 ? undefined : left.slice(hash + 1).trim();
    if (!target && !heading) continue;
    const start = m.index!;
    const link: WikiLink = { raw: m[0], target, embed: m[1] === '!', start, end: start + m[0].length };
    if (heading) link.heading = heading;
    if (alias) link.alias = alias;
    out.push(link);
  }
  return out;
}
