import {
  createQuoteSelector,
  paragraphNumber,
  resolveAnchor,
  type ResolvedAnchor,
} from "@hoard/core";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
} from "react";
import { loadPdfDocument } from "../pdf/loadDocument.ts";
import {
  normalizeOutline,
  resolveOutlineDestination,
  type OutlineItem,
} from "../pdf/outline.ts";
import { PageTextStore } from "../text/pageTextCache.ts";
import { findSearchMatches } from "../text/search.ts";
import {
  extractSelectionFromPages,
  type PageSelectionData,
} from "../text/selectionToOffsets.ts";
import type {
  ActiveHighlight,
  PageDimensions,
  PendingSelection,
  ReaderAnchor,
  ReaderProps,
  SearchMatch,
} from "../types.ts";
import { CitePopover } from "./CitePopover.tsx";
import { Outline } from "./Outline.tsx";
import { Page } from "./Page.tsx";
import { SearchBox } from "./SearchBox.tsx";
import { Toolbar } from "./Toolbar.tsx";

const EMPTY_ANCHORS: readonly ReaderAnchor[] = [];
const EMPTY_MATCHES: readonly SearchMatch[] = [];
const DEFAULT_PAGE_DIMS: PageDimensions = { width: 612, height: 792 };
const MIN_SCALE = 0.25;
const MAX_SCALE = 4;

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

function clampScale(value: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(value * 100) / 100));
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function PdfReader({
  fileUrl,
  initialPage,
  focusAnchor,
  anchors,
  pageLabels: propPageLabels,
  onCite,
  onPositionChange,
  onAnchorResolved,
}: ReaderProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const mountedTextLayersRef = useRef<Map<number, PageSelectionData>>(new Map());

  const onPositionChangeRef = useRef(onPositionChange);
  onPositionChangeRef.current = onPositionChange;
  const onAnchorResolvedRef = useRef(onAnchorResolved);
  onAnchorResolvedRef.current = onAnchorResolved;
  const onCiteRef = useRef(onCite);
  onCiteRef.current = onCite;
  const anchorsRef = useRef(anchors);
  anchorsRef.current = anchors;

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [textStore, setTextStore] = useState<PageTextStore | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [pageDimensions, setPageDimensions] = useState<PageDimensions[]>([]);
  const [pdfPageLabels, setPdfPageLabels] = useState<(string | null)[] | null>(null);
  const [outline, setOutline] = useState<OutlineItem[]>([]);

  const [activePages, setActivePages] = useState<Set<number>>(() => new Set([0]));
  const [currentPage, setCurrentPage] = useState<number>(initialPage ?? 0);

  const [viewportWidth, setViewportWidth] = useState<number>(800);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [manualScale, setManualScale] = useState<number>(1);

  const [outlineOpen, setOutlineOpen] = useState<boolean>(false);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchIndexing, setSearchIndexing] = useState<boolean>(false);
  const [textCacheVersion, setTextCacheVersion] = useState<number>(0);
  const [currentSearchIndex, setCurrentSearchIndex] = useState<number>(0);
  const [searchFocusTrigger, setSearchFocusTrigger] = useState<number>(0);

  const [activeHighlight, setActiveHighlight] = useState<ActiveHighlight | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [citeStatus, setCiteStatus] = useState<
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "copied"; citekey: string; clipboardOk: boolean }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const initialScrollDoneRef = useRef(false);
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;
  const focusAnchorPageRef = useRef(focusAnchor?.pageIndex);
  focusAnchorPageRef.current = focusAnchor?.pageIndex;
  const positionDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const citeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const citeStatusKindRef = useRef(citeStatus.kind);
  citeStatusKindRef.current = citeStatus.kind;
  const refreshSelectionRef = useRef<(() => void) | null>(null);
  const programmaticTargetRef = useRef<{ pageIndex: number; expiresAt: number } | null>(null);
  const flashSeqRef = useRef(0);
  const scrolledFocusKeyRef = useRef<number | null>(null);
  const scrolledSearchKeyRef = useRef<string | null>(null);

  const effectiveLabels = propPageLabels && propPageLabels.length > 0 ? propPageLabels : pdfPageLabels;
  const numPages = pdfDoc?.numPages ?? 0;

  // Load PDF document when fileUrl changes
  useEffect(() => {
    let cancelled = false;

    if (citeTimerRef.current) {
      clearTimeout(citeTimerRef.current);
      citeTimerRef.current = null;
    }
    programmaticTargetRef.current = null;

    const initialStart = Math.max(0, focusAnchorPageRef.current ?? initialPageRef.current ?? 0);
    setIsLoading(true);
    setLoadError(null);
    setPdfDoc(null);
    setTextStore(null);
    setPageDimensions([]);
    setPdfPageLabels(null);
    setOutline([]);
    setCurrentPage(initialStart);
    setActivePages(new Set([initialStart]));
    setCurrentSearchIndex(0);
    setActiveHighlight(null);
    setPendingSelection(null);
    setCiteStatus({ kind: "idle" });
    initialScrollDoneRef.current = false;

    if (!fileUrl) {
      setLoadError("No PDF file URL provided.");
      setIsLoading(false);
      return;
    }

    let task: ReturnType<typeof loadPdfDocument>;
    try {
      task = loadPdfDocument(fileUrl);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load PDF document.";
      setLoadError(message);
      setIsLoading(false);
      return;
    }

    task.promise
      .then(async (doc) => {
        if (cancelled) {
          await task.destroy();
          return;
        }

        const [firstPage, rawOutline, rawLabels] = await Promise.all([
          doc.getPage(1),
          doc.getOutline().catch(() => null),
          doc.getPageLabels().catch(() => null),
        ]);

        if (cancelled) {
          await task.destroy();
          return;
        }

        const clampedStart = Math.max(0, Math.min(doc.numPages - 1, initialStart));
        const vp = firstPage.getViewport({ scale: 1 });
        const baseDims: PageDimensions = { width: vp.width, height: vp.height };
        const dims = Array.from({ length: doc.numPages }, () => ({ ...baseDims }));

        setCurrentPage(clampedStart);
        setActivePages(new Set([clampedStart]));
        setPageDimensions(dims);
        setOutline(normalizeOutline(rawOutline));
        setPdfPageLabels(rawLabels);
        setTextStore(new PageTextStore(doc));
        setPdfDoc(doc);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load PDF document.";
        setLoadError(message);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [fileUrl]);

  // Measure viewport width for fit-width mode
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const update = () => {
      setViewportWidth(el.clientWidth);
    };
    update();

    const observer = new ResizeObserver(() => update());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const baseWidthForFit = pageDimensions[0]?.width ?? DEFAULT_PAGE_DIMS.width;

  const scale = useMemo(() => {
    if (!fitWidth) return manualScale;
    const gutter = viewportWidth < 560 ? 36 : 72;
    const available = Math.max(240, viewportWidth - gutter);
    return clampScale(available / Math.max(1, baseWidthForFit));
  }, [fitWidth, manualScale, viewportWidth, baseWidthForFit]);

  // Scroll helper to jump to a 0-based page index
  const scrollToPage = useCallback(
    (pageIndex: number, behavior: ScrollBehavior = "auto") => {
      const container = viewportRef.current;
      if (!container || numPages === 0) return;
      const clamped = Math.max(0, Math.min(numPages - 1, pageIndex));
      programmaticTargetRef.current =
        behavior === "smooth"
          ? { pageIndex: clamped, expiresAt: performance.now() + 700 }
          : null;
      setCurrentPage(clamped);
      setActivePages((prev) => {
        if (prev.has(clamped)) return prev;
        const next = new Set(prev);
        for (
          let i = Math.max(0, clamped - 1);
          i <= Math.min(numPages - 1, clamped + 1);
          i++
        ) {
          next.add(i);
        }
        return next;
      });

      const pageEl = pageElementsRef.current.get(clamped);
      if (pageEl) {
        const containerRect = container.getBoundingClientRect();
        const pageRect = pageEl.getBoundingClientRect();
        const targetTop = container.scrollTop + (pageRect.top - containerRect.top) - 12;
        container.scrollTo({ top: Math.max(0, targetTop), behavior });
      }
    },
    [numPages],
  );

  // Honour initialPage once pages are laid out (if no focusAnchor supersedes)
  useEffect(() => {
    if (!pdfDoc || pageDimensions.length === 0 || initialScrollDoneRef.current) return;
    initialScrollDoneRef.current = true;

    const startTarget = focusAnchor ? focusAnchor.pageIndex : initialPage;
    if (typeof startTarget === "number" && startTarget > 0) {
      const clamped = Math.max(0, Math.min(pdfDoc.numPages - 1, startTarget));
      setActivePages((prev) => {
        const next = new Set(prev);
        for (let i = Math.max(0, clamped - 1); i <= Math.min(pdfDoc.numPages - 1, clamped + 1); i++) {
          next.add(i);
        }
        return next;
      });
      requestAnimationFrame(() => scrollToPage(clamped, "auto"));
    }
  }, [pdfDoc, pageDimensions.length, initialPage, focusAnchor, scrollToPage]);

  // Virtualisation: IntersectionObserver with ~2 viewports margin
  useEffect(() => {
    const container = viewportRef.current;
    if (!container || !pdfDoc || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        setActivePages((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const rawIdx = (entry.target as HTMLElement).dataset.pageIndex;
            if (rawIdx === undefined) continue;
            const idx = Number.parseInt(rawIdx, 10);
            if (Number.isNaN(idx)) continue;
            if (entry.isIntersecting) {
              if (!next.has(idx)) {
                next.add(idx);
                changed = true;
              }
            } else if (next.has(idx)) {
              next.delete(idx);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      {
        root: container,
        rootMargin: "200% 0px",
        threshold: 0,
      },
    );

    for (const el of pageElementsRef.current.values()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [pdfDoc, pageDimensions.length]);

  const registerPageElement = useCallback((pageIndex: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElementsRef.current.set(pageIndex, el);
    } else {
      pageElementsRef.current.delete(pageIndex);
    }
  }, []);

  const handlePageDimensions = useCallback((pageIndex: number, dims: PageDimensions) => {
    setPageDimensions((prev) => {
      const existing = prev[pageIndex];
      if (
        existing &&
        Math.abs(existing.width - dims.width) <= 0.5 &&
        Math.abs(existing.height - dims.height) <= 0.5
      ) {
        return prev;
      }
      const next = prev.slice();
      next[pageIndex] = dims;
      return next;
    });
  }, []);

  const handleTextLayerReady = useCallback(
    (pageIndex: number, data: PageSelectionData | null) => {
      if (data) {
        mountedTextLayersRef.current.set(pageIndex, data);
      } else {
        mountedTextLayersRef.current.delete(pageIndex);
      }
    },
    [],
  );

  // Track topmost visible page + debounced (~1s) onPositionChange
  useEffect(() => {
    const container = viewportRef.current;
    if (!container || numPages === 0) return;

    const computeTopPosition = (): { pageIndex: number; scroll: number } => {
      const containerRect = container.getBoundingClientRect();
      const atBottom =
        container.scrollHeight > container.clientHeight &&
        container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
      if (atBottom) {
        const lastEl = pageElementsRef.current.get(numPages - 1);
        if (lastEl) {
          const lastRect = lastEl.getBoundingClientRect();
          const scrollFraction = clamp01(
            (containerRect.top - lastRect.top) / Math.max(1, lastRect.height),
          );
          return { pageIndex: numPages - 1, scroll: scrollFraction };
        }
      }

      const topLine = containerRect.top + 8;

      let lo = 0;
      let hi = numPages - 1;
      let found = 0;

      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const el = pageElementsRef.current.get(mid);
        if (!el) break;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > topLine) {
          found = mid;
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }

      const topEl = pageElementsRef.current.get(found);
      if (!topEl) return { pageIndex: found, scroll: 0 };
      const topRect = topEl.getBoundingClientRect();
      const scrollFraction = clamp01(
        (containerRect.top - topRect.top) / Math.max(1, topRect.height),
      );
      return { pageIndex: found, scroll: scrollFraction };
    };

    const clearProgrammaticTarget = () => {
      programmaticTargetRef.current = null;
    };

    const handleScroll = () => {
      const pos = computeTopPosition();
      const target = programmaticTargetRef.current;
      if (target && performance.now() < target.expiresAt) {
        if (pos.pageIndex === target.pageIndex) {
          programmaticTargetRef.current = null;
          setCurrentPage(pos.pageIndex);
        }
      } else {
        programmaticTargetRef.current = null;
        setCurrentPage(pos.pageIndex);
      }

      if (citeStatusKindRef.current === "idle") {
        refreshSelectionRef.current?.();
      }

      if (positionDebounceRef.current) {
        clearTimeout(positionDebounceRef.current);
      }
      positionDebounceRef.current = setTimeout(() => {
        onPositionChangeRef.current?.(pos.pageIndex, pos.scroll);
      }, 1000);
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    container.addEventListener("wheel", clearProgrammaticTarget, { passive: true });
    container.addEventListener("touchstart", clearProgrammaticTarget, { passive: true });
    container.addEventListener("pointerdown", clearProgrammaticTarget, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      container.removeEventListener("wheel", clearProgrammaticTarget);
      container.removeEventListener("touchstart", clearProgrammaticTarget);
      container.removeEventListener("pointerdown", clearProgrammaticTarget);
      if (positionDebounceRef.current) {
        clearTimeout(positionDebounceRef.current);
        positionDebounceRef.current = null;
      }
    };
  }, [numPages]);

  // Resolve focusAnchor: target page ± 2 first, full book only if needed for fuzzy step
  useEffect(() => {
    if (!pdfDoc || !textStore || !focusAnchor) {
      setActiveHighlight(null);
      return;
    }

    const controller = new AbortController();

    const resolveTarget = async () => {
      const windowPages = await textStore.extractWindow(
        focusAnchor.pageIndex,
        2,
        controller.signal,
      );
      if (controller.signal.aborted) return;

      let resolved: ResolvedAnchor | null = resolveAnchor(focusAnchor, windowPages);

      if (resolved === null) {
        const allPages = await textStore.extractAllPages({
          batchSize: 12,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        resolved = resolveAnchor(focusAnchor, allPages);
      }

      const focusId =
        ("id" in focusAnchor && typeof focusAnchor.id === "string"
          ? focusAnchor.id
          : undefined) ??
        anchorsRef.current.find(
          (a) =>
            a.pageIndex === focusAnchor.pageIndex &&
            a.start === focusAnchor.start &&
            a.end === focusAnchor.end,
        )?.id ??
        "";

      onAnchorResolvedRef.current?.(focusId, resolved);

      if (resolved) {
        const flashKey = ++flashSeqRef.current;
        scrolledFocusKeyRef.current = null;
        setActiveHighlight({
          pageIndex: resolved.pageIndex,
          start: resolved.start,
          end: resolved.end,
          flashKey,
        });
        scrollToPage(resolved.pageIndex, "smooth");
        setLiveAnnouncement(`Jumped to cited passage on page ${resolved.pageIndex + 1}`);
      } else {
        setActiveHighlight(null);
        setLiveAnnouncement("Could not locate cited passage in this edition.");
      }
    };

    void resolveTarget();
    return () => controller.abort();
  }, [pdfDoc, textStore, focusAnchor, scrollToPage]);

  const handleFocusHighlightEl = useCallback(
    (el: HTMLElement | null) => {
      if (!el || !activeHighlight) return;
      if (scrolledFocusKeyRef.current === activeHighlight.flashKey) return;
      scrolledFocusKeyRef.current = activeHighlight.flashKey;
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    },
    [activeHighlight],
  );

  // Extract all pages when search query is non-empty
  useEffect(() => {
    if (!searchOpen || !textStore || !searchQuery.trim()) {
      setSearchIndexing(false);
      return;
    }

    const controller = new AbortController();
    setSearchIndexing(true);
    let lastProgressAt = 0;

    textStore
      .extractAllPages({
        batchSize: 20,
        signal: controller.signal,
        onProgress: () => {
          if (controller.signal.aborted) return;
          const now = performance.now();
          if (now - lastProgressAt >= 250) {
            lastProgressAt = now;
            setTextCacheVersion((v) => v + 1);
          }
        },
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTextCacheVersion((v) => v + 1);
          setSearchIndexing(false);
        }
      });

    return () => controller.abort();
  }, [searchOpen, textStore, searchQuery]);

  const searchMatches = useMemo<readonly SearchMatch[]>(() => {
    if (!searchOpen || !textStore || !searchQuery.trim()) return EMPTY_MATCHES;
    // Reference textCacheVersion to recompute as pages finish extracting
    void textCacheVersion;
    return findSearchMatches(textStore.getAllTextsArray(), searchQuery);
  }, [searchOpen, textStore, searchQuery, textCacheVersion]);

  useEffect(() => {
    setCurrentSearchIndex(0);
  }, [searchQuery]);

  const currentSearchMatch =
    searchMatches.length > 0
      ? searchMatches[Math.min(currentSearchIndex, searchMatches.length - 1)] ?? null
      : null;

  useEffect(() => {
    if (currentSearchMatch) {
      scrolledSearchKeyRef.current = null;
      scrollToPage(currentSearchMatch.pageIndex, "smooth");
    }
  }, [currentSearchMatch, scrollToPage]);

  const handleCurrentSearchEl = useCallback(
    (el: HTMLElement | null) => {
      if (!el || !currentSearchMatch) return;
      const key = `${currentSearchMatch.pageIndex}:${currentSearchMatch.start}:${currentSearchIndex}`;
      if (scrolledSearchKeyRef.current === key) return;
      scrolledSearchKeyRef.current = key;
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    },
    [currentSearchMatch, currentSearchIndex],
  );

  // Selection tracking for floating Cite popover
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const updateSelection = () => {
      const sel = typeof window !== "undefined" ? window.getSelection() : null;
      const extracted = extractSelectionFromPages(sel, mountedTextLayersRef.current);
      if (extracted) {
        if (citeTimerRef.current) {
          clearTimeout(citeTimerRef.current);
          citeTimerRef.current = null;
        }
        setPendingSelection(extracted);
        setCiteStatus((prev) => (prev.kind === "copied" ? { kind: "idle" } : prev));
      } else {
        setCiteStatus((prev) => {
          if (prev.kind === "idle") {
            setPendingSelection(null);
          }
          return prev;
        });
      }
    };

    refreshSelectionRef.current = updateSelection;

    const scheduleUpdate = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateSelection, 50);
    };

    document.addEventListener("selectionchange", scheduleUpdate);
    return () => {
      refreshSelectionRef.current = null;
      if (timer) clearTimeout(timer);
      if (citeTimerRef.current) {
        clearTimeout(citeTimerRef.current);
        citeTimerRef.current = null;
      }
      document.removeEventListener("selectionchange", scheduleUpdate);
    };
  }, []);

  const handleCite = useCallback(async () => {
    if (!pendingSelection || !textStore) return;
    if (citeTimerRef.current) {
      clearTimeout(citeTimerRef.current);
      citeTimerRef.current = null;
    }
    setCiteStatus({ kind: "submitting" });

    try {
      const cached = await textStore.getPageText(pendingSelection.pageIndex);
      const quote = createQuoteSelector(
        cached.pageText.text,
        pendingSelection.start,
        pendingSelection.end,
      );
      const paragraph = paragraphNumber(
        cached.pageText.text,
        pendingSelection.start,
      );

      const citekey = await onCiteRef.current({
        pageIndex: pendingSelection.pageIndex,
        start: pendingSelection.start,
        end: pendingSelection.end,
        quote,
        rects: pendingSelection.rects,
        paragraph,
      });

      const clipboardOk = await copyTextToClipboard(citekey);
      window.getSelection()?.removeAllRanges();
      setCiteStatus({ kind: "copied", citekey, clipboardOk });
      setLiveAnnouncement(
        clipboardOk
          ? `Copied citation ${citekey} to clipboard`
          : `Created citation ${citekey}`,
      );

      citeTimerRef.current = setTimeout(() => {
        citeTimerRef.current = null;
        setCiteStatus({ kind: "idle" });
        setPendingSelection(null);
      }, 2800);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to create citation.";
      setCiteStatus({ kind: "error", message });
    }
  }, [pendingSelection, textStore]);

  // Keyboard shortcuts: Ctrl/Cmd+F, j/k/arrows for pages, +/- zoom, Esc closes panels
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const inReaderOrBody =
        !active || active === document.body || rootRef.current?.contains(active);

      const isModF = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f";
      if (isModF) {
        if (inReaderOrBody) {
          e.preventDefault();
          setSearchOpen(true);
          setSearchFocusTrigger((t) => t + 1);
        }
        return;
      }

      if (e.key === "Escape") {
        if (searchOpen) {
          setSearchOpen(false);
          rootRef.current?.focus({ preventScroll: true });
          return;
        }
        if (outlineOpen) {
          setOutlineOpen(false);
          rootRef.current?.focus({ preventScroll: true });
          return;
        }
        if (pendingSelection || citeStatus.kind !== "idle") {
          if (citeTimerRef.current) {
            clearTimeout(citeTimerRef.current);
            citeTimerRef.current = null;
          }
          setPendingSelection(null);
          setCiteStatus({ kind: "idle" });
          window.getSelection()?.removeAllRanges();
          return;
        }
      }

      if (!inReaderOrBody) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "j" || e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        scrollToPage(currentPage + 1, "smooth");
      } else if (e.key === "k" || e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        scrollToPage(currentPage - 1, "smooth");
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setFitWidth(false);
        setManualScale((s) => clampScale((fitWidth ? scale : s) + 0.15));
      } else if (e.key === "-") {
        e.preventDefault();
        setFitWidth(false);
        setManualScale((s) => clampScale((fitWidth ? scale : s) - 0.15));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    searchOpen,
    outlineOpen,
    pendingSelection,
    citeStatus.kind,
    currentPage,
    fitWidth,
    scale,
    scrollToPage,
  ]);

  // Group anchors & search matches per page for stable memoized Page props
  const anchorsByPage = useMemo(() => {
    const map = new Map<number, ReaderAnchor[]>();
    for (const anchor of anchors) {
      const list = map.get(anchor.pageIndex);
      if (list) {
        list.push(anchor);
      } else {
        map.set(anchor.pageIndex, [anchor]);
      }
    }
    return map;
  }, [anchors]);

  const searchMatchesByPage = useMemo(() => {
    const map = new Map<number, SearchMatch[]>();
    for (const match of searchMatches) {
      const list = map.get(match.pageIndex);
      if (list) {
        list.push(match);
      } else {
        map.set(match.pageIndex, [match]);
      }
    }
    return map;
  }, [searchMatches]);

  const handleOutlineSelect = useCallback(
    async (dest: string | unknown[] | null, url: string | null) => {
      if (dest && pdfDoc) {
        const pageIndex = await resolveOutlineDestination(pdfDoc, dest);
        if (pageIndex !== null) {
          scrollToPage(pageIndex, "smooth");
          return;
        }
      }
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    [pdfDoc, scrollToPage],
  );

  const handleSelectAnchor = useCallback((anchor: ReaderAnchor) => {
    setActiveHighlight({
      pageIndex: anchor.pageIndex,
      start: anchor.start,
      end: anchor.end,
      flashKey: ++flashSeqRef.current,
    });
  }, []);

  return (
    <div
      ref={rootRef}
      className={`reader-root${darkMode ? " reader-dark" : ""}`}
      tabIndex={-1}
    >
      <Toolbar
        currentPage={currentPage}
        numPages={numPages}
        pageLabels={effectiveLabels}
        scale={scale}
        fitWidth={fitWidth}
        outlineOpen={outlineOpen}
        hasOutline={outline.length > 0}
        searchOpen={searchOpen}
        darkMode={darkMode}
        onGoToPage={(idx) => scrollToPage(idx, "smooth")}
        onZoomIn={() => {
          setFitWidth(false);
          setManualScale(clampScale(scale + 0.15));
        }}
        onZoomOut={() => {
          setFitWidth(false);
          setManualScale(clampScale(scale - 0.15));
        }}
        onFitWidth={() => setFitWidth(true)}
        onToggleOutline={() => setOutlineOpen((o) => !o)}
        onToggleSearch={() => setSearchOpen((s) => !s)}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
      />

      {searchOpen ? (
        <SearchBox
          query={searchQuery}
          matchCount={searchMatches.length}
          currentIndex={currentSearchIndex}
          isIndexing={searchIndexing}
          focusTrigger={searchFocusTrigger}
          onQueryChange={(q) => {
            setSearchQuery(q);
            setCurrentSearchIndex(0);
          }}
          onNext={() =>
            setCurrentSearchIndex((idx) =>
              searchMatches.length === 0 ? 0 : (idx + 1) % searchMatches.length,
            )
          }
          onPrev={() =>
            setCurrentSearchIndex((idx) =>
              searchMatches.length === 0
                ? 0
                : (idx - 1 + searchMatches.length) % searchMatches.length,
            )
          }
          onClose={() => {
            setSearchOpen(false);
            rootRef.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}

      <div className="reader-body">
        {outlineOpen ? (
          <Outline
            items={outline}
            onSelectDest={handleOutlineSelect}
            onClose={() => {
              setOutlineOpen(false);
              rootRef.current?.focus({ preventScroll: true });
            }}
          />
        ) : null}

        <div
          ref={viewportRef}
          className="reader-viewport"
          role="document"
          aria-label="PDF pages"
          style={{ "--scale-factor": String(scale) } as CSSProperties}
        >
          {isLoading ? (
            <div className="reader-status" role="status">
              Loading PDF…
            </div>
          ) : loadError ? (
            <div className="reader-status reader-error" role="alert">
              Failed to load PDF: {loadError}
            </div>
          ) : pdfDoc && textStore ? (
            <div className="reader-pages">
              {pageDimensions.map((dims, idx) => (
                <Page
                  key={idx}
                  pageIndex={idx}
                  pdfDoc={pdfDoc}
                  textStore={textStore}
                  scale={scale}
                  baseDimensions={dims}
                  isActive={activePages.has(idx)}
                  darkMode={darkMode}
                  anchors={anchorsByPage.get(idx) ?? EMPTY_ANCHORS}
                  activeHighlight={
                    activeHighlight && activeHighlight.pageIndex === idx
                      ? activeHighlight
                      : null
                  }
                  searchMatches={searchMatchesByPage.get(idx) ?? EMPTY_MATCHES}
                  currentSearchMatch={
                    currentSearchMatch && currentSearchMatch.pageIndex === idx
                      ? currentSearchMatch
                      : null
                  }
                  registerPageElement={registerPageElement}
                  onPageDimensions={handlePageDimensions}
                  onTextLayerReady={handleTextLayerReady}
                  onFocusHighlightEl={handleFocusHighlightEl}
                  onCurrentSearchEl={handleCurrentSearchEl}
                  onSelectAnchor={handleSelectAnchor}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <CitePopover
        selection={pendingSelection}
        status={citeStatus}
        onCite={() => void handleCite()}
        onDismiss={() => {
          if (citeTimerRef.current) {
            clearTimeout(citeTimerRef.current);
            citeTimerRef.current = null;
          }
          setCiteStatus({ kind: "idle" });
          setPendingSelection(null);
        }}
      />

      <div className="reader-visually-hidden" aria-live="polite">
        {liveAnnouncement}
      </div>
    </div>
  );
}
