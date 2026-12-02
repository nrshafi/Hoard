import { describe, expect, test } from "bun:test";
import { findSearchMatches } from "./search.ts";

describe("findSearchMatches", () => {
  test("finds case-insensitive matches across pages with exact offsets", () => {
    const pages = [
      "Thinking, Fast and Slow.\nThinking in systems.",
      undefined,
      "Fast thinking is System 1.",
    ];

    const matches = findSearchMatches(pages, "Thinking");
    expect(matches).toEqual([
      { pageIndex: 0, start: 0, end: 8 },
      { pageIndex: 0, start: 25, end: 33 },
      { pageIndex: 2, start: 5, end: 13 },
    ]);
  });

  test("returns empty array for blank query and respects maxMatches", () => {
    expect(findSearchMatches(["hello"], "   ")).toEqual([]);
    expect(findSearchMatches(["a a a a"], "a", 2)).toEqual([
      { pageIndex: 0, start: 0, end: 1 },
      { pageIndex: 0, start: 2, end: 3 },
    ]);
  });
});
