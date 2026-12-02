import { useMemo } from "react";
import { computeRectsForOffsets } from "../text/rangeForOffsets.ts";
import type { ActiveHighlight, CiteRect, SearchMatch } from "../types.ts";

export interface HighlightLayerProps {
  pageIndex: number;
  textDivs: readonly HTMLElement[] | null;
  itemOffsets: readonly number[] | null;
  itemLengths: readonly number[] | null;
  pageEl: HTMLElement | null;
  activeHighlight: ActiveHighlight | null;
  searchMatches: readonly SearchMatch[];
  currentSearchMatch: SearchMatch | null;
  onFocusHighlightEl?: (el: HTMLElement | null) => void;
  onCurrentSearchEl?: (el: HTMLElement | null) => void;
}

interface ComputedHighlight {
  key: string;
  rects: CiteRect[];
  kind: "focus" | "search" | "search-current";
}

export function HighlightLayer({
  pageIndex,
  textDivs,
  itemOffsets,
  itemLengths,
  pageEl,
  activeHighlight,
  searchMatches,
  currentSearchMatch,
  onFocusHighlightEl,
  onCurrentSearchEl,
}: HighlightLayerProps) {
  const highlights = useMemo<ComputedHighlight[]>(() => {
    if (!textDivs || !itemOffsets || !itemLengths || !pageEl) return [];

    const items: ComputedHighlight[] = [];

    for (let i = 0; i < searchMatches.length; i++) {
      const m = searchMatches[i];
      if (!m || m.pageIndex !== pageIndex) continue;
      const isCurrent =
        currentSearchMatch !== null &&
        currentSearchMatch.pageIndex === m.pageIndex &&
        currentSearchMatch.start === m.start &&
        currentSearchMatch.end === m.end;
      const rects = computeRectsForOffsets(
        textDivs,
        itemOffsets,
        itemLengths,
        m.start,
        m.end,
        pageEl,
      );
      if (rects.length > 0) {
        items.push({
          key: `search-${m.start}-${m.end}-${i}`,
          rects,
          kind: isCurrent ? "search-current" : "search",
        });
      }
    }

    if (activeHighlight && activeHighlight.pageIndex === pageIndex) {
      const rects = computeRectsForOffsets(
        textDivs,
        itemOffsets,
        itemLengths,
        activeHighlight.start,
        activeHighlight.end,
        pageEl,
      );
      if (rects.length > 0) {
        items.push({
          key: `focus-${activeHighlight.start}-${activeHighlight.end}-${activeHighlight.flashKey}`,
          rects,
          kind: "focus",
        });
      }
    }

    return items;
  }, [
    pageIndex,
    textDivs,
    itemOffsets,
    itemLengths,
    pageEl,
    activeHighlight,
    searchMatches,
    currentSearchMatch,
  ]);

  if (highlights.length === 0) return null;

  return (
    <div className="reader-highlight-layer" aria-hidden="true">
      {highlights.map((hl) =>
        hl.rects.map((r, rectIdx) => {
          const isFirstFocus = hl.kind === "focus" && rectIdx === 0;
          const isFirstSearch = hl.kind === "search-current" && rectIdx === 0;
          const className =
            hl.kind === "focus"
              ? "reader-highlight-box reader-highlight-focus"
              : hl.kind === "search-current"
                ? "reader-highlight-box reader-highlight-search-current"
                : "reader-highlight-box reader-highlight-search";

          return (
            <div
              key={`${hl.key}-${rectIdx}`}
              ref={
                isFirstFocus
                  ? onFocusHighlightEl
                  : isFirstSearch
                    ? onCurrentSearchEl
                    : undefined
              }
              className={className}
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
              }}
            />
          );
        }),
      )}
    </div>
  );
}
