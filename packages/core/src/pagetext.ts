export interface TextItemLike {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
  height?: number;
}
export interface PageText {
  text: string;
  /** itemOffsets[i] = char offset of item i in text */
  itemOffsets: number[];
}

const PARAGRAPH_GAP = 1.5;

function lineHeight(item: TextItemLike): number {
  if (item.height && item.height > 0) return item.height;
  const d = item.transform?.[3];
  return d ? Math.abs(d) : 0;
}

/**
 * The one function that turns pdf.js text items into a page string (reader and worker must agree on offsets).
 * Appends `str`; `hasEOL` adds '\n'; a vertical gap between consecutive lines above 1.5x the line height adds a second '\n'.
 * Nothing else is normalised, so offsets map 1:1 to items.
 */
export function joinTextItems(items: TextItemLike[]): PageText {
  let text = '';
  const itemOffsets: number[] = [];
  let prevY: number | null = null; // baseline of the last non-empty item on the previous line
  let prevHeight = 0;
  let lineEnded = false;
  for (const item of items) {
    const y = item.transform?.[5];
    if (item.str !== '') {
      if (lineEnded && prevY !== null && y !== undefined && prevHeight > 0) {
        if (Math.abs(prevY - y) > PARAGRAPH_GAP * prevHeight && !text.endsWith('\n\n')) text += '\n';
      }
      lineEnded = false;
    }
    itemOffsets.push(text.length);
    text += item.str;
    if (item.str !== '' && y !== undefined) {
      prevY = y;
      prevHeight = lineHeight(item) || prevHeight;
    }
    if (item.hasEOL) {
      text += '\n';
      lineEnded = true;
    }
  }
  return { text, itemOffsets };
}
