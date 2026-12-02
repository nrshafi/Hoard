/** 1-based paragraph number of `offset`; paragraphs are split on /\n\s*\n/. Leading blank space does not count as a paragraph. */
export function paragraphNumber(pageText: string, offset: number): number {
  let n = 1;
  for (const m of pageText.matchAll(/\n\s*\n/g)) {
    const idx = m.index!;
    if (idx + m[0].length > offset) break;
    if (pageText.slice(0, idx).trim() !== '') n++;
  }
  return n;
}
