import type { OutlineItem } from "../pdf/outline.ts";

export interface OutlineProps {
  items: readonly OutlineItem[];
  onSelectDest: (dest: string | unknown[] | null, url: string | null) => void;
  onClose: () => void;
}

function OutlineBranch({
  items,
  depth,
  onSelectDest,
}: {
  items: readonly OutlineItem[];
  depth: number;
  onSelectDest: (dest: string | unknown[] | null, url: string | null) => void;
}) {
  return (
    <ul className="reader-outline-list" role={depth === 0 ? "tree" : "group"}>
      {items.map((item) => (
        <li key={item.id} className="reader-outline-node" role="treeitem">
          {item.dest ? (
            <button
              type="button"
              className="reader-outline-btn"
              style={{ paddingLeft: `${12 + depth * 14}px` }}
              onClick={() => onSelectDest(item.dest, item.url)}
            >
              <span
                className={`${item.bold ? "is-bold " : ""}${item.italic ? "is-italic" : ""}`}
              >
                {item.title}
              </span>
            </button>
          ) : item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="reader-outline-link"
              style={{ paddingLeft: `${12 + depth * 14}px` }}
            >
              {item.title}
            </a>
          ) : (
            <span
              className="reader-outline-heading"
              style={{ paddingLeft: `${12 + depth * 14}px` }}
            >
              {item.title}
            </span>
          )}

          {item.items.length > 0 ? (
            <OutlineBranch
              items={item.items}
              depth={depth + 1}
              onSelectDest={onSelectDest}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function Outline({ items, onSelectDest, onClose }: OutlineProps) {
  return (
    <aside className="reader-outline-sidebar" aria-label="Document outline">
      <div className="reader-outline-header">
        <h2 className="reader-outline-title">Contents</h2>
        <button
          type="button"
          className="reader-icon-btn"
          onClick={onClose}
          aria-label="Close outline"
        >
          ×
        </button>
      </div>
      <div className="reader-outline-scroll">
        {items.length > 0 ? (
          <OutlineBranch items={items} depth={0} onSelectDest={onSelectDest} />
        ) : (
          <p className="reader-outline-empty">This document has no outline.</p>
        )}
      </div>
    </aside>
  );
}
