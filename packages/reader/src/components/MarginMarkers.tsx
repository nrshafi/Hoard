import { useEffect, useMemo, useRef, useState } from "react";
import { computeAnchorYPosition } from "../text/rangeForOffsets.ts";
import type { ReaderAnchor } from "../types.ts";

export interface MarginMarkersProps {
  anchors: readonly ReaderAnchor[];
  textDivs: readonly HTMLElement[] | null;
  itemOffsets: readonly number[] | null;
  itemLengths: readonly number[] | null;
  pageEl: HTMLElement | null;
  pageTextLength?: number;
  onSelectAnchor?: (anchor: ReaderAnchor) => void;
}

interface PositionedMarker {
  anchor: ReaderAnchor;
  topFraction: number;
}

export function MarginMarkers({
  anchors,
  textDivs,
  itemOffsets,
  itemLengths,
  pageEl,
  pageTextLength,
  onSelectAnchor,
}: MarginMarkersProps) {
  const [openAnchorId, setOpenAnchorId] = useState<string | null>(null);
  const [hoveredAnchorId, setHoveredAnchorId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openAnchorId && !hoveredAnchorId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenAnchorId(null);
        setHoveredAnchorId(null);
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenAnchorId(null);
        setHoveredAnchorId(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [openAnchorId, hoveredAnchorId]);

  const positioned = useMemo<PositionedMarker[]>(() => {
    if (anchors.length === 0) return [];
    const raw = anchors
      .map((anchor) => ({
        anchor,
        topFraction: computeAnchorYPosition(
          textDivs ?? undefined,
          itemOffsets ?? undefined,
          itemLengths ?? undefined,
          anchor.start,
          anchor.end,
          pageEl,
          pageTextLength,
        ),
      }))
      .sort((a, b) => a.topFraction - b.topFraction);

    // De-conflict markers that land very close to the same vertical line
    const minGap = 0.032;
    for (let i = 1; i < raw.length; i++) {
      const prev = raw[i - 1];
      const curr = raw[i];
      if (prev && curr && curr.topFraction - prev.topFraction < minGap) {
        curr.topFraction = Math.min(0.97, prev.topFraction + minGap);
      }
    }
    return raw;
  }, [anchors, textDivs, itemOffsets, itemLengths, pageEl, pageTextLength]);

  if (positioned.length === 0) return null;

  return (
    <div ref={containerRef} className="reader-margin-markers">
      {positioned.map(({ anchor, topFraction }) => {
        const isOpen = openAnchorId === anchor.id || hoveredAnchorId === anchor.id;
        const isPinned = openAnchorId === anchor.id;
        const citeCount = anchor.citedBy.length;

        return (
          <div
            key={anchor.id}
            className="reader-margin-marker-slot"
            style={{ top: `${topFraction * 100}%` }}
            onMouseEnter={() => setHoveredAnchorId(anchor.id)}
            onMouseLeave={() =>
              setHoveredAnchorId((prev) => (prev === anchor.id ? null : prev))
            }
          >
            <button
              type="button"
              className={`reader-margin-marker${isPinned ? " is-open" : ""}${anchor.orphaned ? " is-orphaned" : ""}`}
              aria-label={`Anchor ${anchor.id}${anchor.orphaned ? " (passage not found)" : ""}, ${citeCount} ${citeCount === 1 ? "citation" : "citations"}`}
              aria-expanded={isOpen}
              onClick={() => {
                setOpenAnchorId((prev) => (prev === anchor.id ? null : anchor.id));
                onSelectAnchor?.(anchor);
              }}
            >
              <span className="reader-margin-marker-dot" aria-hidden="true" />
              {citeCount > 1 ? (
                <span className="reader-margin-marker-count">{citeCount}</span>
              ) : null}
            </button>

            {isOpen ? (
              <div
                className={`reader-margin-popover${topFraction < 0.16 ? " is-top" : topFraction > 0.84 ? " is-bottom" : ""}`}
                role="dialog"
                aria-label={`Cited by notes for anchor ${anchor.id}`}
              >
                <div className="reader-margin-popover-header">
                  <span>
                    Anchor #{anchor.id}
                    {anchor.orphaned ? " · passage not found" : ""}
                  </span>
                  {isPinned ? (
                    <button
                      type="button"
                      className="reader-icon-btn reader-margin-close"
                      aria-label="Close citation popover"
                      onClick={() => {
                        setOpenAnchorId(null);
                        setHoveredAnchorId(null);
                      }}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
                {anchor.citedBy.length > 0 ? (
                  <ul className="reader-margin-popover-list">
                    {anchor.citedBy.map((cite) => (
                      <li key={`${cite.href}:${cite.title}`}>
                        <a href={cite.href} className="reader-margin-link">
                          {cite.title || cite.href}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="reader-margin-empty">No citing notes linked yet.</p>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
