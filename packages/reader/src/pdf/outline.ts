import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfOutlineNode = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

export interface OutlineItem {
  id: string;
  title: string;
  bold: boolean;
  italic: boolean;
  dest: string | unknown[] | null;
  url: string | null;
  items: OutlineItem[];
}

export function normalizeOutline(
  nodes: PdfOutlineNode[] | null | undefined,
  prefix = "outline",
): OutlineItem[] {
  if (!nodes || nodes.length === 0) return [];
  return nodes.map((node, idx) => {
    const id = `${prefix}-${idx}`;
    return {
      id,
      title: node.title || "(Untitled)",
      bold: Boolean(node.bold),
      italic: Boolean(node.italic),
      dest: node.dest ?? null,
      url: sanitizeOutlineUrl(node.url),
      items: normalizeOutline(node.items as PdfOutlineNode[] | undefined, id),
    };
  });
}

export function sanitizeOutlineUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, "https://invalid.local");
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolve a PDF outline destination (named string or explicit dest array) to a 0-based page index.
 */
export async function resolveOutlineDestination(
  pdfDoc: PDFDocumentProxy,
  dest: string | unknown[] | null,
): Promise<number | null> {
  if (!dest) return null;

  let resolvedDest: unknown[] | null = null;
  if (typeof dest === "string") {
    resolvedDest = await pdfDoc.getDestination(dest);
  } else if (Array.isArray(dest)) {
    resolvedDest = dest;
  }

  if (!resolvedDest || resolvedDest.length === 0) return null;

  const ref = resolvedDest[0];
  if (typeof ref === "number" && Number.isInteger(ref)) {
    return ref >= 0 && ref < pdfDoc.numPages ? ref : null;
  }

  if (
    ref &&
    typeof ref === "object" &&
    "num" in ref &&
    "gen" in ref &&
    typeof (ref as { num: unknown }).num === "number" &&
    typeof (ref as { gen: unknown }).gen === "number"
  ) {
    try {
      const idx = await pdfDoc.getPageIndex(ref as { num: number; gen: number });
      return idx >= 0 && idx < pdfDoc.numPages ? idx : null;
    } catch {
      return null;
    }
  }

  return null;
}
