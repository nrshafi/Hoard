import type { CiteRect, PendingSelection } from "../types.ts";

export interface SelectionBoundary {
  itemIndex: number;
  offsetInItem: number;
}

export interface PageSelectionData {
  pageIndex: number;
  pageEl: HTMLElement;
  textLayerEl: HTMLElement;
  textDivs: readonly HTMLElement[];
  itemOffsets: readonly number[];
  itemLengths: readonly number[];
}

/**
 * Pure DOM-free mapping from (itemIndex, offsetInItem) boundaries to page character offsets
 * matching `@hoard/core`'s `joinTextItems(items).text`.
 */
export function boundariesToPageOffsets(
  itemOffsets: readonly number[],
  itemLengths: readonly number[],
  start: SelectionBoundary,
  end: SelectionBoundary,
): { start: number; end: number } | null {
  const count = itemOffsets.length;
  if (count === 0 || count !== itemLengths.length) return null;
  if (
    start.itemIndex < 0 ||
    start.itemIndex >= count ||
    end.itemIndex < 0 ||
    end.itemIndex >= count
  ) {
    return null;
  }

  const startBase = itemOffsets[start.itemIndex];
  const startLen = itemLengths[start.itemIndex];
  const endBase = itemOffsets[end.itemIndex];
  const endLen = itemLengths[end.itemIndex];
  if (
    startBase === undefined ||
    startLen === undefined ||
    endBase === undefined ||
    endLen === undefined
  ) {
    return null;
  }

  const clampedStartOffset = Math.max(0, Math.min(startLen, start.offsetInItem));
  const clampedEndOffset = Math.max(0, Math.min(endLen, end.offsetInItem));

  const startOffset = startBase + clampedStartOffset;
  const endOffset = endBase + clampedEndOffset;

  if (endOffset <= startOffset) return null;
  return { start: startOffset, end: endOffset };
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Convert DOM client rects into page-relative normalized [0, 1] bounding boxes.
 */
export function normalizeClientRects(
  clientRects: readonly RectLike[],
  pageRect: RectLike,
): CiteRect[] {
  if (pageRect.width <= 0 || pageRect.height <= 0) return [];

  const result: CiteRect[] = [];
  for (const r of clientRects) {
    if (r.width <= 0.5 || r.height <= 0.5) continue;

    const left = Math.max(pageRect.left, r.left);
    const top = Math.max(pageRect.top, r.top);
    const right = Math.min(pageRect.right, r.right);
    const bottom = Math.min(pageRect.bottom, r.bottom);

    const width = right - left;
    const height = bottom - top;
    if (width <= 0.5 || height <= 0.5) continue;

    result.push({
      x: clamp01((left - pageRect.left) / pageRect.width),
      y: clamp01((top - pageRect.top) / pageRect.height),
      w: clamp01(width / pageRect.width),
      h: clamp01(height / pageRect.height),
    });
  }

  return result;
}

function getOffsetWithinElement(el: HTMLElement, targetNode: Node, targetOffset: number): number {
  if (targetNode === el) {
    let total = 0;
    const limit = Math.min(targetOffset, el.childNodes.length);
    for (let i = 0; i < limit; i++) {
      total += el.childNodes[i]?.textContent?.length ?? 0;
    }
    return total;
  }

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    if (current === targetNode) {
      return total + targetOffset;
    }
    total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return total;
}

function findSpanAncestor(
  node: Node,
  textLayerEl: HTMLElement,
  spanToIndex: Map<HTMLElement, number>,
): { span: HTMLElement; itemIndex: number } | null {
  let cur: Node | null = node;
  while (cur && cur !== textLayerEl) {
    if (cur instanceof HTMLElement) {
      const idx = spanToIndex.get(cur);
      if (idx !== undefined) {
        return { span: cur, itemIndex: idx };
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

function resolveBoundary(
  node: Node,
  offset: number,
  isEnd: boolean,
  data: PageSelectionData,
  spanToIndex: Map<HTMLElement, number>,
): SelectionBoundary | null {
  const direct = findSpanAncestor(node, data.textLayerEl, spanToIndex);
  if (direct) {
    const charOffset = getOffsetWithinElement(direct.span, node, offset);
    return { itemIndex: direct.itemIndex, offsetInItem: charOffset };
  }

  // Boundary landed on `.textLayer`, `.markedContent`, or `<br>`.
  // Locate the first connected span after (for start) or last span before (for end).
  const probeRange = document.createRange();
  try {
    probeRange.setStart(node, offset);
    probeRange.collapse(true);
  } catch {
    return null;
  }

  if (!isEnd) {
    for (let i = 0; i < data.textDivs.length; i++) {
      const span = data.textDivs[i];
      if (!span || !span.isConnected || (data.itemLengths[i] ?? 0) === 0) continue;
      const cmp = probeRange.comparePoint(span, 0);
      // cmp === 1 means span starts after probeRange, cmp === 0 means inside/at
      if (cmp >= 0) {
        return { itemIndex: i, offsetInItem: 0 };
      }
    }
    return null;
  }

  for (let i = data.textDivs.length - 1; i >= 0; i--) {
    const span = data.textDivs[i];
    const len = data.itemLengths[i] ?? 0;
    if (!span || !span.isConnected || len === 0) continue;
    const cmp = probeRange.comparePoint(span, span.childNodes.length);
    // cmp <= 0 means span end is at or before probeRange
    if (cmp <= 0) {
      return { itemIndex: i, offsetInItem: len };
    }
  }
  return null;
}

function findEdgeSpan(
  data: PageSelectionData,
  fromEnd: boolean,
): { span: HTMLElement; itemIndex: number } | null {
  if (!fromEnd) {
    for (let i = 0; i < data.textDivs.length; i++) {
      const span = data.textDivs[i];
      if (span && span.isConnected && (data.itemLengths[i] ?? 0) > 0) {
        return { span, itemIndex: i };
      }
    }
    return null;
  }

  for (let i = data.textDivs.length - 1; i >= 0; i--) {
    const span = data.textDivs[i];
    if (span && span.isConnected && (data.itemLengths[i] ?? 0) > 0) {
      return { span, itemIndex: i };
    }
  }
  return null;
}

/**
 * Extract page-relative offsets and client rects from a browser Selection.
 * If the selection spans multiple pages, it is clamped to the first intersecting page
 * and `spansMultiplePages` is set to `true`.
 */
export function extractSelectionFromPages(
  selection: Selection | null,
  pages: ReadonlyMap<number, PageSelectionData>,
): PendingSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }

  const range = selection.getRangeAt(0);
  if (range.collapsed) return null;

  const sortedPages = Array.from(pages.values()).sort((a, b) => a.pageIndex - b.pageIndex);
  const intersecting: PageSelectionData[] = [];

  for (const page of sortedPages) {
    if (!page.textLayerEl.isConnected) continue;
    try {
      if (range.intersectsNode(page.textLayerEl)) {
        intersecting.push(page);
      }
    } catch {
      // Ignore detached nodes
    }
  }

  if (intersecting.length === 0) return null;

  const firstPage = intersecting[0];
  if (!firstPage) return null;
  const spansMultiplePages = intersecting.length > 1;

  const spanToIndex = new Map<HTMLElement, number>();
  for (let i = 0; i < firstPage.textDivs.length; i++) {
    const div = firstPage.textDivs[i];
    if (div) spanToIndex.set(div, i);
  }

  // Build a range clamped to firstPage.textLayerEl
  const clampedRange = document.createRange();
  const startInFirst = firstPage.textLayerEl.contains(range.startContainer);
  const endInFirst = firstPage.textLayerEl.contains(range.endContainer);

  let startBoundary: SelectionBoundary | null = null;
  let endBoundary: SelectionBoundary | null = null;

  if (startInFirst) {
    clampedRange.setStart(range.startContainer, range.startOffset);
    startBoundary = resolveBoundary(
      range.startContainer,
      range.startOffset,
      false,
      firstPage,
      spanToIndex,
    );
  } else {
    const firstSpan = findEdgeSpan(firstPage, false);
    if (!firstSpan) return null;
    clampedRange.setStart(firstSpan.span, 0);
    startBoundary = { itemIndex: firstSpan.itemIndex, offsetInItem: 0 };
  }

  if (endInFirst) {
    clampedRange.setEnd(range.endContainer, range.endOffset);
    endBoundary = resolveBoundary(
      range.endContainer,
      range.endOffset,
      true,
      firstPage,
      spanToIndex,
    );
  } else {
    const lastSpan = findEdgeSpan(firstPage, true);
    if (!lastSpan) return null;
    clampedRange.setEnd(lastSpan.span, lastSpan.span.childNodes.length);
    endBoundary = {
      itemIndex: lastSpan.itemIndex,
      offsetInItem: firstPage.itemLengths[lastSpan.itemIndex] ?? 0,
    };
  }

  if (!startBoundary || !endBoundary) return null;

  const offsets = boundariesToPageOffsets(
    firstPage.itemOffsets,
    firstPage.itemLengths,
    startBoundary,
    endBoundary,
  );
  if (!offsets) return null;

  const pageRect = firstPage.pageEl.getBoundingClientRect();
  const rawRects = Array.from(clampedRange.getClientRects());
  const rects = normalizeClientRects(rawRects, pageRect);
  const bounding = clampedRange.getBoundingClientRect();

  return {
    pageIndex: firstPage.pageIndex,
    start: offsets.start,
    end: offsets.end,
    rects,
    spansMultiplePages,
    anchorRect: {
      top: bounding.top,
      left: bounding.left,
      width: bounding.width,
      height: bounding.height,
    },
  };
}
