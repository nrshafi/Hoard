/**
 * Returns the printed label for a 0-based page index, falling back to 1-based page number.
 */
export function getDisplayPageLabel(
  pageIndex: number,
  pageLabels?: (string | null)[] | null,
): string {
  const label = pageLabels?.[pageIndex];
  if (typeof label === "string" && label.trim().length > 0) {
    return label.trim();
  }
  return String(pageIndex + 1);
}

/**
 * Resolve user input (printed label like "iv" or 1-based page number like "12")
 * into a 0-based page index.
 */
export function resolvePageInput(
  input: string,
  pageLabels: (string | null)[] | null | undefined,
  numPages: number,
): number | null {
  if (numPages <= 0) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (pageLabels && pageLabels.length > 0) {
    const exactIdx = pageLabels.findIndex(
      (label) => typeof label === "string" && label.trim() === trimmed,
    );
    if (exactIdx !== -1 && exactIdx < numPages) {
      return exactIdx;
    }

    const lower = trimmed.toLowerCase();
    const ciIdx = pageLabels.findIndex(
      (label) => typeof label === "string" && label.trim().toLowerCase() === lower,
    );
    if (ciIdx !== -1 && ciIdx < numPages) {
      return ciIdx;
    }
  }

  if (/^\d+$/.test(trimmed)) {
    const pageNum = Number.parseInt(trimmed, 10);
    if (pageNum >= 1 && pageNum <= numPages) {
      return pageNum - 1;
    }
  }

  return null;
}
