import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  RenderingCancelledException,
  TextLayer,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist";
import type { CachedPageText, PageTextStore } from "../text/pageTextCache.ts";
import type { PageSelectionData } from "../text/selectionToOffsets.ts";
import type { ActiveHighlight, PageDimensions, ReaderAnchor, SearchMatch } from "../types.ts";
import { HighlightLayer } from "./HighlightLayer.tsx";
import { MarginMarkers } from "./MarginMarkers.tsx";

export interface PageProps {
  pageIndex: number;
  pdfDoc: PDFDocumentProxy;
  textStore: PageTextStore;
  scale: number;
  baseDimensions: PageDimensions;
  isActive: boolean;
  darkMode: boolean;
  anchors: readonly ReaderAnchor[];
  activeHighlight: ActiveHighlight | null;
  searchMatches: readonly SearchMatch[];
  currentSearchMatch: SearchMatch | null;
  registerPageElement: (pageIndex: number, el: HTMLDivElement | null) => void;
  onPageDimensions: (pageIndex: number, dims: PageDimensions) => void;
  onTextLayerReady: (pageIndex: number, data: PageSelectionData | null) => void;
  onFocusHighlightEl?: (el: HTMLElement | null) => void;
  onCurrentSearchEl?: (el: HTMLElement | null) => void;
  onSelectAnchor?: (anchor: ReaderAnchor) => void;
}

function isCancellationError(err: unknown): boolean {
  if (err instanceof RenderingCancelledException) return true;
  if (err && typeof err === "object" && "name" in err) {
    const name = (err as { name?: unknown }).name;
    return name === "AbortException" || name === "RenderingCancelledException";
  }
  return false;
}

export const Page = memo(function Page({
  pageIndex,
  pdfDoc,
  textStore,
  scale,
  baseDimensions,
  isActive,
  darkMode,
  anchors,
  activeHighlight,
  searchMatches,
  currentSearchMatch,
  registerPageElement,
  onPageDimensions,
  onTextLayerReady,
  onFocusHighlightEl,
  onCurrentSearchEl,
  onSelectAnchor,
}: PageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const loadedPageRef = useRef<PDFPageProxy | null>(null);
  const baseDimsRef = useRef(baseDimensions);
  baseDimsRef.current = baseDimensions;

  const [userUnit, setUserUnit] = useState<number>(1);
  const [renderedTextData, setRenderedTextData] = useState<{
    textDivs: HTMLElement[];
    cached: CachedPageText;
  } | null>(null);

  const setContainerRef = useCallback(
    (el: HTMLDivElement | null) => {
      pageRef.current = el;
      registerPageElement(pageIndex, el);
    },
    [pageIndex, registerPageElement],
  );

  const widthPx = Math.max(1, Math.floor(baseDimensions.width * scale));
  const heightPx = Math.max(1, Math.floor(baseDimensions.height * scale));

  useEffect(() => {
    if (!isActive) {
      setRenderedTextData(null);
      onTextLayerReady(pageIndex, null);
      if (canvasRef.current) {
        canvasRef.current.width = 0;
        canvasRef.current.height = 0;
      }
      if (loadedPageRef.current) {
        loadedPageRef.current.cleanup();
        loadedPageRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayer: TextLayer | null = null;

    const run = async () => {
      try {
        const page = await pdfDoc.getPage(pageIndex + 1);
        if (cancelled) return;
        loadedPageRef.current = page;

        const baseVp = page.getViewport({ scale: 1 });
        const expectedDims = baseDimsRef.current;
        if (
          Math.abs(baseVp.width - expectedDims.width) > 0.5 ||
          Math.abs(baseVp.height - expectedDims.height) > 0.5
        ) {
          onPageDimensions(pageIndex, { width: baseVp.width, height: baseVp.height });
        }

        const viewport = page.getViewport({ scale });
        setUserUnit(viewport.userUnit);
        const pageEl = pageRef.current;
        if (pageEl) {
          pageEl.style.setProperty("--scale-factor", String(viewport.scale));
          pageEl.style.setProperty("--user-unit", String(viewport.userUnit));
        }

        const canvas = canvasRef.current;
        if (canvas) {
          const outputScale =
            typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
          canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
          canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          const transform =
            outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

          renderTask = page.render({
            canvas,
            viewport,
            transform,
          });
        }

        const textContent = await page.getTextContent();
        if (cancelled) return;
        const cached = textStore.cacheTextContent(pageIndex, textContent);

        const textLayerEl = textLayerRef.current;
        if (textLayerEl) {
          textLayerEl.replaceChildren();
          textLayer = new TextLayer({
            textContentSource: textContent,
            container: textLayerEl,
            viewport,
          });
          await textLayer.render();
        }

        if (renderTask) {
          await renderTask.promise;
        }
        if (cancelled) return;

        if (textLayer && textLayerEl && pageRef.current) {
          const textDivs = textLayer.textDivs;
          setRenderedTextData({ textDivs, cached });
          onTextLayerReady(pageIndex, {
            pageIndex,
            pageEl: pageRef.current,
            textLayerEl,
            textDivs,
            itemOffsets: cached.pageText.itemOffsets,
            itemLengths: cached.itemLengths,
          });
        }
      } catch (err) {
        if (!isCancellationError(err) && !cancelled) {
          console.error(`Failed to render PDF page ${pageIndex + 1}:`, err);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
      onTextLayerReady(pageIndex, null);
      if (canvasRef.current) {
        canvasRef.current.width = 0;
        canvasRef.current.height = 0;
      }
      if (textLayerRef.current) {
        textLayerRef.current.replaceChildren();
      }
    };
  }, [
    isActive,
    pdfDoc,
    textStore,
    pageIndex,
    scale,
    onPageDimensions,
    onTextLayerReady,
  ]);

  return (
    <div
      ref={setContainerRef}
      className="reader-page"
      data-page-index={pageIndex}
      style={
        {
          width: `${widthPx}px`,
          height: `${heightPx}px`,
          "--scale-factor": String(scale),
          "--user-unit": String(userUnit),
        } as React.CSSProperties
      }
    >
      {isActive ? (
        <>
          <canvas
            ref={canvasRef}
            className={`reader-canvas${darkMode ? " reader-dark-canvas" : ""}`}
            aria-label={`Page ${pageIndex + 1}`}
          />
          <HighlightLayer
            pageIndex={pageIndex}
            textDivs={renderedTextData?.textDivs ?? null}
            itemOffsets={renderedTextData?.cached.pageText.itemOffsets ?? null}
            itemLengths={renderedTextData?.cached.itemLengths ?? null}
            pageEl={pageRef.current}
            activeHighlight={activeHighlight}
            searchMatches={searchMatches}
            currentSearchMatch={currentSearchMatch}
            onFocusHighlightEl={onFocusHighlightEl}
            onCurrentSearchEl={onCurrentSearchEl}
          />
          <div ref={textLayerRef} className="textLayer" />
          <MarginMarkers
            anchors={anchors}
            textDivs={renderedTextData?.textDivs ?? null}
            itemOffsets={renderedTextData?.cached.pageText.itemOffsets ?? null}
            itemLengths={renderedTextData?.cached.itemLengths ?? null}
            pageEl={pageRef.current}
            pageTextLength={renderedTextData?.cached.pageText.text.length}
            onSelectAnchor={onSelectAnchor}
          />
        </>
      ) : (
        <div className="reader-page-placeholder" aria-hidden="true">
          <span>Page {pageIndex + 1}</span>
        </div>
      )}
    </div>
  );
});
