import { joinTextItems, type PageText, type TextItemLike } from "@hoard/core";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface CachedPageText {
  pageText: PageText;
  itemLengths: number[];
}

export interface TextContentLike {
  items: readonly unknown[];
}

function isTextItemLike(item: unknown): item is TextItemLike {
  return typeof item === "object" && item !== null && "str" in item && typeof (item as { str: unknown }).str === "string";
}

export function buildCachedPageText(content: TextContentLike): CachedPageText {
  const items = content.items.filter(isTextItemLike);
  const pageText = joinTextItems(items);
  const itemLengths = items.map((item) => item.str.length);
  return { pageText, itemLengths };
}

export class PageTextStore {
  #doc: PDFDocumentProxy;
  #cache = new Map<number, CachedPageText>();
  #inflight = new Map<number, Promise<CachedPageText>>();

  constructor(doc: PDFDocumentProxy) {
    this.#doc = doc;
  }

  getCached(pageIndex: number): CachedPageText | undefined {
    return this.#cache.get(pageIndex);
  }

  cacheTextContent(pageIndex: number, content: TextContentLike): CachedPageText {
    const existing = this.#cache.get(pageIndex);
    if (existing) return existing;
    const entry = buildCachedPageText(content);
    this.#cache.set(pageIndex, entry);
    return entry;
  }

  getAllTextsArray(): string[] {
    const arr = new Array<string>(this.#doc.numPages).fill("");
    for (const [idx, entry] of this.#cache.entries()) {
      if (idx >= 0 && idx < arr.length) {
        arr[idx] = entry.pageText.text;
      }
    }
    return arr;
  }

  async getPageText(pageIndex: number): Promise<CachedPageText> {
    const cached = this.#cache.get(pageIndex);
    if (cached) return cached;

    const existing = this.#inflight.get(pageIndex);
    if (existing) return existing;

    const promise = (async () => {
      const page = await this.#doc.getPage(pageIndex + 1);
      const content = await page.getTextContent();
      return this.cacheTextContent(pageIndex, content);
    })();

    this.#inflight.set(pageIndex, promise);
    try {
      return await promise;
    } finally {
      this.#inflight.delete(pageIndex);
    }
  }

  /**
   * Extract text for `[center - radius .. center + radius]` (used first for `focusAnchor`).
   */
  async extractWindow(
    centerPageIndex: number,
    radius = 2,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const start = Math.max(0, centerPageIndex - radius);
    const end = Math.min(this.#doc.numPages - 1, centerPageIndex + radius);
    const indices: number[] = [];
    for (let i = start; i <= end; i++) {
      indices.push(i);
    }
    // Order closest to centerPageIndex first
    indices.sort((a, b) => Math.abs(a - centerPageIndex) - Math.abs(b - centerPageIndex));

    await Promise.all(
      indices.map(async (idx) => {
        if (signal?.aborted) return;
        await this.getPageText(idx);
      }),
    );

    return this.getAllTextsArray();
  }

  /**
   * Extract all uncached pages in small batches so the main thread stays responsive.
   */
  async extractAllPages(
    options?: {
      batchSize?: number;
      signal?: AbortSignal;
      onProgress?: (loaded: number, total: number) => void;
    },
  ): Promise<string[]> {
    const batchSize = options?.batchSize ?? 12;
    const signal = options?.signal;
    const total = this.#doc.numPages;

    for (let i = 0; i < total; i += batchSize) {
      if (signal?.aborted) break;
      const batch: Promise<CachedPageText>[] = [];
      for (let j = i; j < Math.min(total, i + batchSize); j++) {
        if (!this.#cache.has(j)) {
          batch.push(this.getPageText(j));
        }
      }
      if (batch.length > 0) {
        await Promise.all(batch);
      }
      options?.onProgress?.(this.#cache.size, total);
    }

    return this.getAllTextsArray();
  }
}
