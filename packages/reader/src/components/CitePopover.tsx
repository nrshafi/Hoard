import type { PendingSelection } from "../types.ts";

export interface CitePopoverProps {
  selection: PendingSelection | null;
  status:
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "copied"; citekey: string; clipboardOk: boolean }
    | { kind: "error"; message: string };
  onCite: () => void;
  onDismiss: () => void;
}

export function CitePopover({
  selection,
  status,
  onCite,
  onDismiss,
}: CitePopoverProps) {
  if (!selection && status.kind === "idle") return null;

  const rect = selection?.anchorRect ?? {
    top: 64,
    left: 24,
    width: 120,
    height: 24,
  };

  const vw = typeof window !== "undefined" ? window.innerWidth : 800;
  const preferredTop = rect.top - 48;
  const top = preferredTop > 12 ? preferredTop : rect.top + rect.height + 8;
  const estimatedWidth = selection?.spansMultiplePages ? 310 : 210;
  const maxLeft = Math.max(12, vw - estimatedWidth - 12);
  const left = Math.max(12, Math.min(maxLeft, rect.left + rect.width / 2 - 90));

  return (
    <div
      className="reader-cite-popover"
      style={{ top: `${top}px`, left: `${left}px` }}
      role="region"
      aria-label="Citation action"
      onMouseDown={(e) => {
        // Keep the browser's text selection intact when clicking Cite
        e.preventDefault();
      }}
    >
      {status.kind === "copied" ? (
        <div className="reader-cite-confirmation" role="status" aria-live="polite">
          <span>
            {status.clipboardOk ? "Copied " : "Created "}
            <code>{status.citekey}</code>
          </span>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onDismiss}
            aria-label="Dismiss confirmation"
          >
            ×
          </button>
        </div>
      ) : status.kind === "error" ? (
        <div className="reader-cite-error" role="alert">
          <span>{status.message}</span>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      ) : (
        <div className="reader-cite-actions">
          <button
            type="button"
            className="reader-cite-btn"
            disabled={status.kind === "submitting"}
            onClick={onCite}
          >
            {status.kind === "submitting" ? "Citing…" : "Cite"}
          </button>
          {selection?.spansMultiplePages ? (
            <span className="reader-cite-note">
              Spans pages — limited to first page
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
