import { describe, expect, test } from "bun:test";
import {
  boundariesToPageOffsets,
  normalizeClientRects,
} from "./selectionToOffsets.ts";

describe("boundariesToPageOffsets", () => {
  test("maps single-item and multi-item boundaries to page char offsets", () => {
    // Equivalent to joinTextItems([
    //   { str: "Hello", hasEOL: true },
    //   { str: "world", hasEOL: false },
    //   { str: "!", hasEOL: false }
    // ]) -> "Hello\nworld!", offsets [0, 6, 11]
    const itemOffsets = [0, 6, 11];
    const itemLengths = [5, 5, 1];

    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 0, offsetInItem: 2 },
        { itemIndex: 0, offsetInItem: 5 },
      ),
    ).toEqual({ start: 2, end: 5 });

    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 0, offsetInItem: 1 },
        { itemIndex: 2, offsetInItem: 1 },
      ),
    ).toEqual({ start: 1, end: 12 });
  });

  test("clamps out-of-range offsets within items and rejects empty/reversed ranges", () => {
    const itemOffsets = [0, 5, 12];
    const itemLengths = [4, 5, 3];

    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 0, offsetInItem: -3 },
        { itemIndex: 1, offsetInItem: 99 },
      ),
    ).toEqual({ start: 0, end: 10 });

    // Collapsed
    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 1, offsetInItem: 2 },
        { itemIndex: 1, offsetInItem: 2 },
      ),
    ).toBeNull();

    // Reversed
    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 2, offsetInItem: 0 },
        { itemIndex: 1, offsetInItem: 3 },
      ),
    ).toBeNull();

    // Out of bounds itemIndex
    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: -1, offsetInItem: 0 },
        { itemIndex: 1, offsetInItem: 2 },
      ),
    ).toBeNull();
  });

  test("handles empty-string items between non-empty items", () => {
    // e.g. empty item with hasEOL emitting a blank line:
    // ["First", "", "Second"] -> "First\n\nSecond"
    const itemOffsets = [0, 6, 7];
    const itemLengths = [5, 0, 6];

    expect(
      boundariesToPageOffsets(
        itemOffsets,
        itemLengths,
        { itemIndex: 0, offsetInItem: 0 },
        { itemIndex: 2, offsetInItem: 6 },
      ),
    ).toEqual({ start: 0, end: 13 });
  });
});

describe("normalizeClientRects", () => {
  const pageRect = {
    left: 100,
    top: 200,
    right: 700,
    bottom: 1000,
    width: 600,
    height: 800,
  };

  test("converts client rects to [0, 1] page-relative boxes and clips overflow", () => {
    const rects = normalizeClientRects(
      [
        { left: 250, top: 400, right: 550, bottom: 420, width: 300, height: 20 },
        // Clipped on left and bottom
        { left: 80, top: 980, right: 400, bottom: 1050, width: 320, height: 70 },
        // Zero-width rect (ignored)
        { left: 200, top: 300, right: 200, bottom: 320, width: 0, height: 20 },
      ],
      pageRect,
    );

    expect(rects).toEqual([
      { x: 0.25, y: 0.25, w: 0.5, h: 0.025 },
      { x: 0, y: 0.975, w: 0.5, h: 0.025 },
    ]);
  });

  test("returns empty array for zero-sized page rect", () => {
    expect(
      normalizeClientRects(
        [{ left: 10, top: 10, right: 50, bottom: 20, width: 40, height: 10 }],
        { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
      ),
    ).toEqual([]);
  });
});
