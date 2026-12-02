import { describe, expect, test } from "bun:test";
import { createQuoteSelector, paragraphNumber, resolveAnchor } from "@hoard/core";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PageTextStore } from "./pageTextCache.ts";
import { offsetsToItemRange } from "./rangeForOffsets.ts";
import { boundariesToPageOffsets } from "./selectionToOffsets.ts";

interface MockItem {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
  height?: number;
}

function makeMockDoc(pages: MockItem[][]) {
  const getPageCalls: number[] = [];
  const doc = {
    numPages: pages.length,
    async getPage(pageNumber: number) {
      getPageCalls.push(pageNumber);
      const items = pages[pageNumber - 1] ?? [];
      return {
        async getTextContent() {
          return { items, styles: {}, lang: null };
        },
      };
    },
  } as unknown as PDFDocumentProxy;
  return { doc, getPageCalls };
}

describe("PageTextStore", () => {
  test("deduplicates inflight/cached getPageText and supports cacheTextContent", async () => {
    const { doc, getPageCalls } = makeMockDoc([
      [{ str: "First page", hasEOL: false }],
      [{ str: "Second page", hasEOL: false }],
    ]);
    const store = new PageTextStore(doc);

    const [a, b] = await Promise.all([store.getPageText(0), store.getPageText(0)]);
    expect(a).toBe(b);
    expect(a.pageText.text).toBe("First page");
    expect(getPageCalls).toEqual([1]);

    const preCached = store.cacheTextContent(1, {
      items: [{ str: "Second page", hasEOL: false }],
    });
    expect(preCached.pageText.text).toBe("Second page");
    await store.getPageText(1);
    expect(getPageCalls).toEqual([1]);
  });

  test("extractWindow loads only target page +/- radius, closest page first", async () => {
    const pages: MockItem[][] = Array.from({ length: 20 }, (_, i) => [
      { str: `Page ${i} text`, hasEOL: false },
    ]);
    const { doc, getPageCalls } = makeMockDoc(pages);
    const store = new PageTextStore(doc);

    const texts = await store.extractWindow(10, 2);
    expect(getPageCalls).toEqual([11, 10, 12, 9, 13]);
    expect(texts).toHaveLength(20);
    expect(texts[10]).toBe("Page 10 text");
    expect(texts[0]).toBe("");
    expect(texts[19]).toBe("");
  });

  test("extractAllPages skips cached pages, reports progress, and respects abort signal", async () => {
    const pages: MockItem[][] = Array.from({ length: 10 }, (_, i) => [
      { str: `Content ${i}`, hasEOL: false },
    ]);
    const { doc, getPageCalls } = makeMockDoc(pages);
    const store = new PageTextStore(doc);

    await store.getPageText(2);
    const progress: Array<[number, number]> = [];
    const all = await store.extractAllPages({
      batchSize: 4,
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });

    expect(all[2]).toBe("Content 2");
    expect(all[9]).toBe("Content 9");
    expect(getPageCalls.filter((n) => n === 3)).toHaveLength(1);
    expect(progress.at(-1)).toEqual([10, 10]);

    const controller = new AbortController();
    controller.abort();
    const { doc: doc2, getPageCalls: calls2 } = makeMockDoc(pages);
    const store2 = new PageTextStore(doc2);
    await store2.extractAllPages({ batchSize: 3, signal: controller.signal });
    expect(calls2).toEqual([]);
  });

  test("integrates with @hoard/core quote, paragraph, and anchor resolution", async () => {
    const { doc } = makeMockDoc([
      [
        { str: "Introductory paragraph.", hasEOL: true, transform: [1, 0, 0, 12, 0, 700], height: 12 },
        { str: "System 1 operates automatically and quickly.", hasEOL: false, transform: [1, 0, 0, 12, 0, 660], height: 12 },
      ],
    ]);
    const store = new PageTextStore(doc);
    const cached = await store.getPageText(0);

    // Select "operates automatically" inside item 1
    const sel = boundariesToPageOffsets(
      cached.pageText.itemOffsets,
      cached.itemLengths,
      { itemIndex: 1, offsetInItem: 9 },
      { itemIndex: 1, offsetInItem: 31 },
    );
    expect(sel).not.toBeNull();
    const quote = createQuoteSelector(cached.pageText.text, sel!.start, sel!.end);
    expect(quote.exact).toBe("operates automatically");
    expect(paragraphNumber(cached.pageText.text, sel!.start)).toBe(2);

    const itemRange = offsetsToItemRange(
      cached.pageText.itemOffsets,
      cached.itemLengths,
      sel!.start,
      sel!.end,
    );
    expect(itemRange).toEqual({
      startItem: 1,
      startOffset: 9,
      endItem: 1,
      endOffset: 31,
    });

    const resolved = resolveAnchor(
      { pageIndex: 0, start: sel!.start, end: sel!.end, quote },
      store.getAllTextsArray(),
    );
    expect(resolved).toEqual({
      pageIndex: 0,
      start: sel!.start,
      end: sel!.end,
      method: "position",
      score: 1,
    });
  });
});
