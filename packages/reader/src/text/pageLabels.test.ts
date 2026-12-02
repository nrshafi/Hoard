import { describe, expect, test } from "bun:test";
import { getDisplayPageLabel, resolvePageInput } from "./pageLabels.ts";

describe("pageLabels", () => {
  const labels = ["i", "ii", "iii", "1", "2", "3", null];

  test("getDisplayPageLabel prefers printed label and falls back to 1-based page number", () => {
    expect(getDisplayPageLabel(0, labels)).toBe("i");
    expect(getDisplayPageLabel(3, labels)).toBe("1");
    expect(getDisplayPageLabel(6, labels)).toBe("7");
    expect(getDisplayPageLabel(2, null)).toBe("3");
  });

  test("resolvePageInput matches printed labels case-insensitively before falling back to 1-based numbers", () => {
    // Printed label "1" is at pageIndex 3, NOT pageIndex 0!
    expect(resolvePageInput("1", labels, 7)).toBe(3);
    expect(resolvePageInput("ii", labels, 7)).toBe(1);
    expect(resolvePageInput("III", labels, 7)).toBe(2);
    // Numeric fallback when no printed label matches
    expect(resolvePageInput("7", labels, 7)).toBe(6);
    expect(resolvePageInput("5", null, 7)).toBe(4);
  });

  test("resolvePageInput rejects out-of-range and blank inputs", () => {
    expect(resolvePageInput("", labels, 7)).toBeNull();
    expect(resolvePageInput("0", labels, 7)).toBeNull();
    expect(resolvePageInput("8", labels, 7)).toBeNull();
    expect(resolvePageInput("xiv", labels, 7)).toBeNull();
  });
});
