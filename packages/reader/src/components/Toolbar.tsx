import { useEffect, useState, type FormEvent } from "react";
import { getDisplayPageLabel, resolvePageInput } from "../text/pageLabels.ts";

export interface ToolbarProps {
  currentPage: number;
  numPages: number;
  pageLabels?: (string | null)[] | null;
  scale: number;
  fitWidth: boolean;
  outlineOpen: boolean;
  hasOutline: boolean;
  searchOpen: boolean;
  darkMode: boolean;
  onGoToPage: (pageIndex: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitWidth: () => void;
  onToggleOutline: () => void;
  onToggleSearch: () => void;
  onToggleDarkMode: () => void;
}

export function Toolbar({
  currentPage,
  numPages,
  pageLabels,
  scale,
  fitWidth,
  outlineOpen,
  hasOutline,
  searchOpen,
  darkMode,
  onGoToPage,
  onZoomIn,
  onZoomOut,
  onFitWidth,
  onToggleOutline,
  onToggleSearch,
  onToggleDarkMode,
}: ToolbarProps) {
  const displayLabel = getDisplayPageLabel(currentPage, pageLabels);
  const [pageInput, setPageInput] = useState(displayLabel);
  const [invalidInput, setInvalidInput] = useState(false);

  useEffect(() => {
    setPageInput(displayLabel);
    setInvalidInput(false);
  }, [displayLabel]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolved = resolvePageInput(pageInput, pageLabels, numPages);
    if (resolved !== null) {
      setInvalidInput(false);
      onGoToPage(resolved);
    } else {
      setInvalidInput(true);
    }
  };

  const zoomPercent = Math.round(scale * 100);

  return (
    <div className="reader-toolbar" role="toolbar" aria-label="PDF reader controls">
      <div className="reader-toolbar-group">
        <button
          type="button"
          className={`reader-btn${outlineOpen ? " is-active" : ""}`}
          onClick={onToggleOutline}
          aria-label="Toggle table of contents"
          aria-expanded={outlineOpen}
          disabled={!hasOutline && !outlineOpen}
          title={hasOutline ? "Toggle outline" : "No outline available"}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M2.5 4h11M2.5 8h8M2.5 12h10" strokeLinecap="round" />
          </svg>
          <span className="reader-btn-label">Outline</span>
        </button>
      </div>

      <div className="reader-toolbar-group reader-page-controls">
        <button
          type="button"
          className="reader-btn"
          onClick={() => onGoToPage(Math.max(0, currentPage - 1))}
          disabled={numPages === 0 || currentPage <= 0}
          aria-label="Previous page"
          title="Previous page (k / Left)"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M10 3.5L5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <form onSubmit={handleSubmit} className="reader-page-form">
          <label htmlFor="reader-page-input" className="reader-visually-hidden">
            Go to page
          </label>
          <input
            id="reader-page-input"
            type="text"
            inputMode="text"
            className={`reader-page-input${invalidInput ? " is-invalid" : ""}`}
            value={pageInput}
            onChange={(e) => {
              setPageInput(e.target.value);
              if (invalidInput) setInvalidInput(false);
            }}
            onBlur={() => {
              setPageInput(displayLabel);
              setInvalidInput(false);
            }}
            aria-invalid={invalidInput}
            aria-label="Current page or label"
            disabled={numPages === 0}
          />
          <span className="reader-page-total" aria-label={`of ${numPages} pages`}>
            / {numPages || "–"}
          </span>
        </form>

        <button
          type="button"
          className="reader-btn"
          onClick={() => onGoToPage(Math.min(numPages - 1, currentPage + 1))}
          disabled={numPages === 0 || currentPage >= numPages - 1}
          aria-label="Next page"
          title="Next page (j / Right)"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M6 3.5L10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <div className="reader-toolbar-group">
        <button
          type="button"
          className="reader-btn"
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out (-)"
        >
          <span aria-hidden="true">−</span>
        </button>

        <button
          type="button"
          className={`reader-btn reader-zoom-readout${fitWidth ? " is-active" : ""}`}
          onClick={onFitWidth}
          aria-label={`Fit width (current zoom ${zoomPercent}%)`}
          aria-pressed={fitWidth}
          title="Fit to width"
        >
          {fitWidth ? `Fit (${zoomPercent}%)` : `${zoomPercent}%`}
        </button>

        <button
          type="button"
          className="reader-btn"
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in (+)"
        >
          <span aria-hidden="true">+</span>
        </button>

        <button
          type="button"
          className={`reader-btn${searchOpen ? " is-active" : ""}`}
          onClick={onToggleSearch}
          aria-label="Search in document"
          aria-expanded={searchOpen}
          title="Search (Ctrl/Cmd+F)"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="7" cy="7" r="4.25" />
            <path d="M10.2 10.2L13.5 13.5" strokeLinecap="round" />
          </svg>
          <span className="reader-btn-label">Find</span>
        </button>

        <button
          type="button"
          className={`reader-btn${darkMode ? " is-active" : ""}`}
          onClick={onToggleDarkMode}
          aria-label="Toggle dark mode"
          aria-pressed={darkMode}
          title="Toggle dark reading mode"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path
              d="M12.8 10.1A5.2 5.2 0 0 1 5.9 3.2a5.2 5.2 0 1 0 6.9 6.9Z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="reader-btn-label">Dark</span>
        </button>
      </div>
    </div>
  );
}
