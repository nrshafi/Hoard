import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from "pdfjs-dist";

type GetDocumentParams = NonNullable<Parameters<typeof getDocument>[0]> & {
  /**
   * Explicitly disabled for defense-in-depth (CVE-2024-4367).
   * Removed in newer pdfjs-dist builds, kept in runtime init object per Hoard policy.
   */
  isEvalSupported?: boolean;
};

/**
 * Configure the PDF.js worker script URL (must be same-origin or blob: under strict CSP).
 *
 * How `apps/web` (Vite) should wire this at app startup or before mounting `<PdfReader />`:
 *
 * ```ts
 * // Option 1 (recommended in Vite — bundles worker as a static asset URL):
 * import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
 * import { configurePdfWorker } from "@hoard/reader";
 * configurePdfWorker(pdfWorkerUrl);
 *
 * // Option 2 (standard ESM / bundler supporting package URL resolution):
 * configurePdfWorker(
 *   new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString(),
 * );
 * ```
 */
export function configurePdfWorker(workerUrl: string): void {
  GlobalWorkerOptions.workerSrc = workerUrl;
}

/**
 * Configure a pre-instantiated dedicated Worker for PDF.js (takes precedence over workerSrc).
 */
export function configurePdfWorkerPort(port: Worker | null): void {
  GlobalWorkerOptions.workerPort = port;
}

function ensureWorkerConfigured(): void {
  if (!GlobalWorkerOptions.workerSrc && !GlobalWorkerOptions.workerPort) {
    // Fallback for bundlers that resolve bare specifiers in `new URL(..., import.meta.url)`.
    // Apps with strict CSP should call `configurePdfWorker(pdfWorkerUrl)` explicitly.
    GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
}

export interface LoadedPdfTask {
  task: PDFDocumentLoadingTask;
  promise: Promise<PDFDocumentProxy>;
  destroy: () => Promise<void>;
}

/**
 * Start loading a PDF document from `fileUrl` with `isEvalSupported: false` and no CDN URLs.
 */
export function loadPdfDocument(fileUrl: string): LoadedPdfTask {
  ensureWorkerConfigured();

  const params: GetDocumentParams = {
    url: fileUrl,
    isEvalSupported: false,
  };

  const task = getDocument(params);
  return {
    task,
    promise: task.promise,
    destroy: () => task.destroy(),
  };
}
