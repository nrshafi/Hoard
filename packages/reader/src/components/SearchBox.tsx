import { useEffect, useRef, type KeyboardEvent } from "react";

export interface SearchBoxProps {
  query: string;
  matchCount: number;
  currentIndex: number;
  isIndexing: boolean;
  focusTrigger?: number;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function SearchBox({
  query,
  matchCount,
  currentIndex,
  isIndexing,
  focusTrigger,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}: SearchBoxProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusTrigger]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) {
        onPrev();
      } else {
        onNext();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const hasQuery = query.trim().length > 0;
  const statusText = !hasQuery
    ? ""
    : isIndexing
      ? matchCount > 0
        ? `${currentIndex + 1} of ${matchCount}…`
        : "Indexing…"
      : matchCount > 0
        ? `${currentIndex + 1} of ${matchCount}`
        : "0 of 0";

  return (
    <div className="reader-search-box" role="search" aria-label="Search within PDF">
      <label htmlFor="reader-search-input" className="reader-visually-hidden">
        Search document text
      </label>
      <input
        id="reader-search-input"
        ref={inputRef}
        type="search"
        className="reader-search-input"
        placeholder="Find in document…"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />

      {hasQuery ? (
        <span className="reader-search-count" aria-live="polite">
          {statusText}
        </span>
      ) : null}

      <button
        type="button"
        className="reader-icon-btn"
        onClick={onPrev}
        disabled={matchCount === 0}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
      >
        ↑
      </button>
      <button
        type="button"
        className="reader-icon-btn"
        onClick={onNext}
        disabled={matchCount === 0}
        aria-label="Next match"
        title="Next match (Enter)"
      >
        ↓
      </button>
      <button
        type="button"
        className="reader-icon-btn"
        onClick={onClose}
        aria-label="Close search"
        title="Close search (Esc)"
      >
        ×
      </button>
    </div>
  );
}
