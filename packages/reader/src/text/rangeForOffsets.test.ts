import { describe, expect, test } from "bun:test";
import { offsetsToItemRange } from "./rangeForOffsets.ts";
import { boundariesToPageOffsets } from "./selectionToOffsets.ts";

describe("offsetsToItemRange", () => {
  test("maps single-item and multi-item page offsets back to item boundaries", () => {
    // Text: "Alpha\n\nBeta gamma" -> items ["Alpha", "", "Beta ", "gamma"]
    const itemOffsets = [0, 6, 7, 12];
    const itemLengths = [5, 0, 5, 5];

    expect(offsetsToItemRange(itemOffsets, itemLengths, 1, 4)).toEqual({
      startItem: 0,
      startOffset: 1,
      endItem: 0,
      endOffset: 4,
    });

    expect(offsetsToItemRange(itemOffsets, itemLengths, 2, 15)).toEqual({
      startItem: 0,
      startOffset: 2,
      endItem: 3,
      endOffset: 3,
    });
  });

  test("skips zero-length items and handles boundaries falling in newline gaps", () => {
    const itemOffsets = [0, 6, 7, 12];
    const itemLengths = [5, 0, 5, 5];

    // Range starts at offset 5 (on '\n') and ends at 10 (inside item 2)
    expect(offsetsToItemRange(itemOffsets, itemLengths, 5, 10)).toEqual({
      startItem: 2,
      startOffset: 0,
      endItem: 2,
      endOffset: 3,
    });

    // Range purely inside the '\n\n' gap between item 0 and item 2
    expect(offsetsToItemRange(itemOffsets, itemLengths, 5, 7)).toBeNull();
  });

  test("round-trips with boundariesToPageOffsets", () => {
    const itemOffsets = [0, 12, 19, 31, 40];
    const itemLengths = [11, 6, 10, 8, 5];

    const forward = boundariesToPageOffsets(
      itemOffsets,
      itemLengths,
      { itemIndex: 1, offsetInItem: 2 },
      { itemIndex: 4, offsetInItem: 4 },
    );
    expect(forward).toEqual({ start: 14, end: 44 });

    const back = offsetsToItemRange(itemOffsets, itemLengths, forward!.start, forward!.end);
    expect(back).toEqual({
      startItem: 1,
      startOffset: 2,
      endItem: 4,
      endOffset: 4,
    });
  });

  test("returns null for invalid inputs", () => {
    expect(offsetsToItemRange([], [], 0, 5)).toBeNull();
    expect(offsetsToItemRange([0], [5], 3, 3)).toBeNull();
    expect(offsetsToItemRange([0], [5], -1, 3)).toBeNull();
    expect(offsetsToItemRange([0], [5], 10, 15)).toBeNull();
  });
});
