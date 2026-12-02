import { readFile } from 'node:fs/promises';
import { joinTextItems, type TextItemLike } from '@hoard/core';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

type GetDocumentParams = NonNullable<Parameters<typeof getDocument>[0]> & {
  isEvalSupported?: boolean;
};

export interface ExtractedPdf {
  pageCount: number;
  pageLabels: (string | null)[] | null;
  pages: string[];
}

function isTextItem(item: unknown): item is TextItemLike {
  return typeof item === 'object' && item !== null && 'str' in item && typeof (item as { str: unknown }).str === 'string';
}

/**
 * Extract per-page text (via @hoard/core joinTextItems) and page labels from a PDF file or buffer
 * using pdfjs-dist's legacy build with isEvalSupported: false.
 */
export async function extractPdfText(input: string | Uint8Array): Promise<ExtractedPdf> {
  const raw = typeof input === 'string' ? await readFile(input) : input;
  // Pass a fresh Uint8Array copy so pdf.js never detaches a caller-owned buffer.
  const data = new Uint8Array(raw.byteLength);
  data.set(raw);

  const params: GetDocumentParams = {
    data,
    isEvalSupported: false,
    // Same font options as the browser reader (pdf.js browser defaults: its Node defaults are the opposite), so page
    // text is derived the same way in both places. disableFontFace only changes how glyphs are drawn; useSystemFonts
    // decides whether standard-14 font programs are loaded (affecting their encoding and widths) or left to the
    // system, which can change character mapping and space insertion for non-embedded fonts. getTextContent() runs
    // with its defaults (normalisation on, no marked content), exactly like the reader's calls.
    disableFontFace: false,
    useSystemFonts: true,
    verbosity: 0,
  };

  const loadingTask = getDocument(params);
  try {
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;
    const rawLabels = await pdf.getPageLabels();
    const pageLabels = rawLabels ? rawLabels.map((l) => (typeof l === 'string' && l.length > 0 ? l : null)) : null;

    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        const tc = await page.getTextContent();
        const items: TextItemLike[] = [];
        for (const item of tc.items) {
          if (isTextItem(item)) items.push(item);
        }
        pages.push(joinTextItems(items).text);
      } finally {
        page.cleanup();
      }
    }

    return { pageCount, pageLabels, pages };
  } finally {
    await loadingTask.destroy();
  }
}
