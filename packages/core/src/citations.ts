export interface Locator {
  label: 'p' | 'pp' | 'chap' | 'sec' | 'para';
  value: string;
}
export interface CiteItem {
  citekey: string;
  anchorId?: string;
  locator?: Locator;
  prefix?: string;
  suffix?: string;
}
export interface CiteGroup {
  raw: string;
  start: number;
  end: number;
  items: CiteItem[];
}

const KEY = String.raw`[\p{L}\p{M}\p{N}_](?:[\p{L}\p{M}\p{N}_:.\-/]*[\p{L}\p{M}\p{N}_])?`;
const ITEM = new RegExp(
  String.raw`^(?<prefix>.*?)(?:^|(?<=\s))@(?<key>${KEY})(?:#(?<id>[a-z0-9]{6})(?![\p{L}\p{M}\p{N}_]))?(?<rest>.*)$`,
  'su',
);
const LOCATOR_LABELS: Record<string, Locator['label']> = {
  p: 'p', page: 'p', pp: 'pp', pages: 'pp', chap: 'chap', chapter: 'chap', sec: 'sec', section: 'sec', para: 'para', paragraph: 'para',
};
const LOCATOR = /^(p|pp|page|pages|chap|chapter|sec|section|para|paragraph)\.?\s+([\p{L}\p{M}\p{N}]+(?:[-–—:.][\p{L}\p{M}\p{N}]+)*)\s*(.*)$/isu;
const GROUP = /\[([^\[\]]*@[^\[\]]*)\]/g;

function parseItem(src: string): CiteItem | null {
  const m = ITEM.exec(src.trim());
  if (!m?.groups) return null;
  const { prefix = '', key, id, rest = '' } = m.groups;
  let tail = rest.trim();
  if (tail.startsWith('#')) return null; // malformed anchor id
  const item: CiteItem = { citekey: key! };
  const pre = prefix.trim();
  if (pre) item.prefix = pre;
  if (id) item.anchorId = id;
  if (tail.startsWith(',')) tail = tail.slice(1).trim();
  if (tail) {
    const loc = LOCATOR.exec(tail);
    if (loc) {
      item.locator = { label: LOCATOR_LABELS[loc[1]!.toLowerCase()]!, value: loc[2]! };
      tail = (loc[3] ?? '').replace(/^[,;\s]+/, '').trim();
    }
    if (tail) item.suffix = tail;
  }
  return item;
}

/** Find Pandoc bracketed citation groups. Offsets cover the whole `[...]`; `end` is exclusive. */
export function parseCitations(text: string): CiteGroup[] {
  const out: CiteGroup[] = [];
  for (const m of text.matchAll(GROUP)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (text[end] === '(') continue; // [text](url) link
    if (text[start - 1] === '[' && text[end] === ']') continue; // inside a wikilink
    if (text[start - 1] === '\\') continue; // escaped bracket
    const items: CiteItem[] = [];
    let ok = true;
    for (const part of m[1]!.split(';')) {
      const item = parseItem(part);
      if (!item) {
        ok = false;
        break;
      }
      items.push(item);
    }
    if (ok && items.length) out.push({ raw: m[0], start, end, items });
  }
  return out;
}

export function formatCiteKey(item: Pick<CiteItem, 'citekey' | 'anchorId'>): string {
  return item.anchorId ? `[@${item.citekey}#${item.anchorId}]` : `[@${item.citekey}]`;
}
