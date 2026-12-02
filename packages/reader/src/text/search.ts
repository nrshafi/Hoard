import type { SearchMatch } from "../types.ts";

/**
 * Case-insensitive substring search across joined page texts.
 */
export function findSearchMatches(
  pages: readonly (string | undefined)[],
  query: string,
  maxMatches = 2000,
): SearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const matches: SearchMatch[] = [];
  const needleLen = needle.length;

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const text = pages[pageIndex];
    if (!text) continue;
    const haystack = text.toLowerCase();
    let pos = 0;
    while (pos <= haystack.length - needleLen) {
      const idx = haystack.indexOf(needle, pos);
      if (idx === -1) break;
      matches.push({
        pageIndex,
        start: idx,
        end: idx + needleLen,
      });
      if (matches.length >= maxMatches) {
        return matches;
      }
      pos = idx + Math.max(1, needleLen);
    }
  }

  return matches;
}
