import type { CiteRect } from "../types.ts";
import { normalizeClientRects } from "./selectionToOffsets.ts";

export interface ItemTextRange {
  startItem: number;
  startOffset: number;
  endItem: number;
  endOffset: number;
}

/**
 * Pure DOM-free mapping from page character offsets `[start, end)` to the
 * corresponding `(startItem, startOffset) .. (endItem, endOffset)` inside `itemOffsets`.
 */
export function offsetsToItemRange(
  itemOffsets: readonly number[],
  itemLengths: readonly number[],
  start: number,
  end: number,
): ItemTextRange | null {
  const count = itemOffsets.length;
  if (count === 0 || count !== itemLengths.length) return null;
  if (start < 0 || end <= start) return null;

  // Binary search for the first item whose end (`itemOffsets[i] + itemLengths[i]`) > start.
  // Because itemOffsets is monotonically non-decreasing, we find the first index where
  // itemOffsets[i] >= start, then step back if the previous non-empty item still covers `start`.
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const off = itemOffsets[mid] ?? 0;
    if (off <= start) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  let candidate = Math.max(0, lo - 1);
  // Step backward over any items sharing the same offset if needed
  while (candidate > 0 && (itemOffsets[candidate] ?? 0) > start) {
    candidate--;
  }

  let startItem = -1;
  for (let i = candidate; i < count; i++) {
    const off = itemOffsets[i] ?? 0;
    const len = itemLengths[i] ?? 0;
    if (off >= end) break;
    if (len > 0 && off + len > start) {
      startItem = i;
      break;
    }
  }

  if (startItem === -1) return null;

  // Find the last non-empty item with `itemOffsets[j] < end` and `itemOffsets[j] + itemLengths[j] > start`
  let endLo = startItem;
  let endHi = count;
  while (endLo < endHi) {
    const mid = (endLo + endHi) >>> 1;
    const off = itemOffsets[mid] ?? 0;
    if (off < end) {
      endLo = mid + 1;
    } else {
      endHi = mid;
    }
  }

  let endItem = -1;
  for (let j = Math.min(count - 1, endLo - 1); j >= startItem; j--) {
    const off = itemOffsets[j] ?? 0;
    const len = itemLengths[j] ?? 0;
    if (len > 0 && off < end && off + len > start) {
      endItem = j;
      break;
    }
  }

  if (endItem === -1) return null;

  const startBase = itemOffsets[startItem] ?? 0;
  const startLen = itemLengths[startItem] ?? 0;
  const endBase = itemOffsets[endItem] ?? 0;
  const endLen = itemLengths[endItem] ?? 0;

  return {
    startItem,
    startOffset: Math.max(0, Math.min(startLen, start - startBase)),
    endItem,
    endOffset: Math.max(0, Math.min(endLen, end - endBase)),
  };
}

function findTextPositionInElement(
  el: HTMLElement,
  charOffset: number,
): { node: Node; offset: number } {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, charOffset);
  let lastText: Text | null = null;
  let current = walker.nextNode();

  while (current) {
    const textNode = current as Text;
    lastText = textNode;
    const len = textNode.data.length;
    if (remaining <= len) {
      return { node: textNode, offset: remaining };
    }
    remaining -= len;
    current = walker.nextNode();
  }

  if (lastText) {
    return { node: lastText, offset: lastText.data.length };
  }
  return { node: el, offset: 0 };
}

/**
 * Create a live DOM `Range` over text-layer spans for `[start, end)` page offsets.
 */
export function createRangeForOffsets(
  textDivs: readonly HTMLElement[],
  itemOffsets: readonly number[],
  itemLengths: readonly number[],
  start: number,
  end: number,
): Range | null {
  const itemRange = offsetsToItemRange(itemOffsets, itemLengths, start, end);
  if (!itemRange) return null;

  const startEl = textDivs[itemRange.startItem];
  const endEl = textDivs[itemRange.endItem];
  if (!startEl || !endEl || !startEl.isConnected || !endEl.isConnected) {
    return null;
  }

  const startPos = findTextPositionInElement(startEl, itemRange.startOffset);
  const endPos = findTextPositionInElement(endEl, itemRange.endOffset);

  const range = document.createRange();
  try {
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);
    return range;
  } catch {
    return null;
  }
}

/**
 * Compute page-relative `[0, 1]` highlight rectangles for `[start, end)` using
 * a DOM `Range` over the rendered text-layer spans and `getClientRects()`.
 */
export function computeRectsForOffsets(
  textDivs: readonly HTMLElement[],
  itemOffsets: readonly number[],
  itemLengths: readonly number[],
  start: number,
  end: number,
  pageEl: HTMLElement,
): CiteRect[] {
  const range = createRangeForOffsets(textDivs, itemOffsets, itemLengths, start, end);
  if (!range) return [];
  const pageRect = pageEl.getBoundingClientRect();
  return normalizeClientRects(Array.from(range.getClientRects()), pageRect);
}

/**
 * Compute normalized vertical position `[0, 1]` for a margin marker on a page.
 */
export function computeAnchorYPosition(
  textDivs: readonly HTMLElement[] | undefined,
  itemOffsets: readonly number[] | undefined,
  itemLengths: readonly number[] | undefined,
  start: number,
  end: number,
  pageEl: HTMLElement | null,
  fallbackTextLength?: number,
): number {
  if (textDivs && itemOffsets && itemLengths && pageEl) {
    const rects = computeRectsForOffsets(textDivs, itemOffsets, itemLengths, start, end, pageEl);
    if (rects.length > 0 && rects[0]) {
      return rects[0].y;
    }
  }

  if (fallbackTextLength && fallbackTextLength > 0) {
    return Math.max(0.02, Math.min(0.96, start / fallbackTextLength));
  }

  return 0.08;
}
