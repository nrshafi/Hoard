/**
 * Browser-only: imports pdf.js through @hoard/reader. Always load it with React.lazy inside <ClientOnly>
 * (see reader-mount.tsx) so the server render never evaluates this module.
 */
import '@hoard/reader/reader.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PdfReader, configurePdfWorker, type CiteSelectionPayload } from '@hoard/reader';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { toast } from 'sonner';
import { createAnchor, markAnchorOrphaned, saveReadingPosition, type ReaderData } from '~/server/reader';

configurePdfWorker(pdfWorkerUrl);

/** Map the app's design tokens onto the reader's CSS variables so its chrome follows the light/dark theme. */
const READER_THEME = {
  '--reader-bg': 'var(--muted)',
  '--reader-fg': 'var(--foreground)',
  '--reader-surface': 'var(--card)',
  '--reader-border': 'var(--border)',
  '--reader-muted': 'var(--muted-foreground)',
  '--reader-accent': 'var(--primary)',
  '--reader-accent-fg': 'var(--primary-foreground)',
} as React.CSSProperties;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function ReaderView({
  data,
  initialPage,
}: {
  data: ReaderData;
  initialPage: number;
}) {
  const editionId = data.edition.id;
  const [orphans, setOrphans] = useState<string[]>([]);
  const flagged = useRef(new Set<string>());
  const restored = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ pageIndex: number; scroll: number } | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) void saveReadingPosition({ data: { editionId, ...p } }).catch(() => {});
  }, [editionId]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const onPositionChange = useCallback(
    (pageIndex: number, scroll: number) => {
      pending.current = { pageIndex, scroll: Math.max(0, scroll) };
      if (!timer.current) timer.current = setTimeout(flush, 1500);
    },
    [flush],
  );

  const onCite = useCallback(
    async (sel: CiteSelectionPayload) => {
      try {
        const citeKey = await createAnchor({
          data: {
            editionId,
            pageIndex: sel.pageIndex,
            start: sel.start,
            end: sel.end,
            quote: sel.quote,
            rects: sel.rects,
            paragraph: sel.paragraph,
          },
        });
        const copied = await copyText(citeKey);
        toast.success(copied ? `Copied ${citeKey}` : `Created ${citeKey}`, {
          description: copied ? undefined : 'Copy it from here: clipboard access was blocked.',
        });
        return citeKey;
      } catch (err) {
        toast.error(err instanceof Error && err.message ? err.message : 'Could not create the citation');
        throw err;
      }
    },
    [editionId],
  );

  const onAnchorResolved = useCallback(
    (id: string, result: unknown) => {
      // What the server has stored for this anchor (the owner is the only one who ever writes it).
      const stored = data.focusAnchor?.id === id ? data.focusAnchor.orphaned : data.anchors.find((a) => a.id === id)?.orphaned;
      if (result === null) {
        setOrphans((prev) => (prev.includes(id) ? prev : [...prev, id]));
        if (data.canFlagOrphans && !stored && !flagged.current.has(id)) {
          flagged.current.add(id);
          void markAnchorOrphaned({ data: { anchorId: id, status: 'orphaned' } }).catch(() => {});
        }
        return;
      }
      // Found again: the flag is not one-way. Put it back to ok.
      setOrphans((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev));
      if (data.canFlagOrphans && (stored || flagged.current.has(id)) && !restored.current.has(id)) {
        restored.current.add(id);
        flagged.current.delete(id);
        void markAnchorOrphaned({ data: { anchorId: id, status: 'ok' } }).catch(() => restored.current.delete(id));
      }
    },
    [data.canFlagOrphans, data.focusAnchor, data.anchors],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {orphans.length > 0 ? (
        <p role="status" className="border-b bg-destructive/10 px-3 py-1.5 text-sm text-destructive">
          This passage could not be found (orphaned): the text in this file no longer matches the original citation.
        </p>
      ) : null}
      <div className="min-h-0 flex-1" style={READER_THEME}>
        <PdfReader
          fileUrl={`/f/edition/${encodeURIComponent(editionId)}`}
          initialPage={initialPage}
          focusAnchor={data.focusAnchor}
          anchors={data.anchors}
          pageLabels={data.pageLabels}
          onCite={onCite}
          onPositionChange={onPositionChange}
          onAnchorResolved={onAnchorResolved}
        />
      </div>
    </div>
  );
}
