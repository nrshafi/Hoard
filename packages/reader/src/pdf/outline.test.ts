import { describe, expect, test } from "bun:test";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  normalizeOutline,
  resolveOutlineDestination,
  sanitizeOutlineUrl,
  type PdfOutlineNode,
} from "./outline.ts";

describe("outline helpers", () => {
  test("sanitizeOutlineUrl permits http/https and rejects javascript/data URLs", () => {
    expect(sanitizeOutlineUrl("https://example.com/book")).toBe("https://example.com/book");
    expect(sanitizeOutlineUrl("http://localhost:3000/n/test")).toBe("http://localhost:3000/n/test");
    expect(sanitizeOutlineUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeOutlineUrl("data:text/html,<script>")).toBeNull();
    expect(sanitizeOutlineUrl(null)).toBeNull();
  });

  test("normalizeOutline flattens ids, defaults untitled nodes, and sanitizes nested urls", () => {
    const raw = [
      {
        title: "",
        bold: true,
        italic: false,
        color: new Uint8ClampedArray([0, 0, 0]),
        dest: "ch1",
        url: null,
        unsafeUrl: undefined,
        newWindow: undefined,
        count: 1,
        items: [
          {
            title: "Section 1.1",
            bold: false,
            italic: true,
            color: new Uint8ClampedArray([0, 0, 0]),
            dest: null,
            url: "javascript:void(0)",
            unsafeUrl: undefined,
            newWindow: undefined,
            count: 0,
            items: [],
          },
        ],
      },
    ] as unknown as PdfOutlineNode[];

    expect(normalizeOutline(raw)).toEqual([
      {
        id: "outline-0",
        title: "(Untitled)",
        bold: true,
        italic: false,
        dest: "ch1",
        url: null,
        items: [
          {
            id: "outline-0-0",
            title: "Section 1.1",
            bold: false,
            italic: true,
            dest: null,
            url: null,
            items: [],
          },
        ],
      },
    ]);
  });

  test("resolveOutlineDestination resolves named destinations, numeric indices, and page refs", async () => {
    const fakeDoc = {
      numPages: 12,
      async getDestination(name: string) {
        if (name === "chapter-2") return [{ num: 42, gen: 0 }, { name: "XYZ" }, 0, 700, null];
        return null;
      },
      async getPageIndex(ref: { num: number; gen: number }) {
        if (ref.num === 42 && ref.gen === 0) return 7;
        throw new Error("Unknown ref");
      },
    } as unknown as PDFDocumentProxy;

    expect(await resolveOutlineDestination(fakeDoc, "chapter-2")).toBe(7);
    expect(await resolveOutlineDestination(fakeDoc, "missing")).toBeNull();
    expect(await resolveOutlineDestination(fakeDoc, [3, { name: "Fit" }])).toBe(3);
    expect(await resolveOutlineDestination(fakeDoc, [99])).toBeNull();
    expect(await resolveOutlineDestination(fakeDoc, [{ num: 999, gen: 0 }])).toBeNull();
    expect(await resolveOutlineDestination(fakeDoc, null)).toBeNull();
  });
});
