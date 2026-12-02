/**
 * Reader logic shared by the server functions in ./reader.ts and the unit tests. Server-only: imported only from
 * server function handlers (TanStack's compiler drops those imports from the client bundle) and from tests.
 */
import {
  canView,
  createQuoteSelector,
  formatCiteKey,
  newAnchorId,
  paragraphNumber,
  type Viewer,
} from '@hoard/core';
import {
  eq,
  getAnchor,
  getEdition,
  getEditionPages,
  getWorkById,
  insertAnchor,
  listAnchorsForEdition,
  listCitationsForAnchor,
  schema,
  upsertReadingPosition,
  type HoardDb,
} from '@hoard/db';

export interface CreateAnchorInput {
  editionId: string;
  pageIndex: number;
  start: number;
  end: number;
  quote: { exact: string; prefix: string; suffix: string };
  rects: { x: number; y: number; w: number; h: number }[];
  paragraph?: number;
}

export class AnchorError extends Error {}

/**
 * Core of the cite flow (also unit-tested). Verifies that `quote.exact` really is on the stored page text:
 * the offsets must match exactly, or else the closest occurrence of the quote on that page is used. The stored
 * quote context (prefix/suffix) and paragraph number are recomputed from the server's page text, never taken
 * from the client. Returns the `[@citekey#id]` string.
 */
export function createAnchorForViewer(db: HoardDb, viewer: Viewer, input: CreateAnchorInput): { citeKey: string; id: string } {
  const edition = getEdition(db, input.editionId);
  if (!edition || !canView(viewer, edition)) throw new AnchorError('Edition not found');
  const work = getWorkById(db, edition.workId);
  if (!work) throw new AnchorError('Edition not found');

  const page = getEditionPages(db, edition.id, input.pageIndex, input.pageIndex)[0];
  if (!page) throw new AnchorError('Page not found');
  const text = page.text;
  const exact = input.quote.exact;

  let start = input.start;
  if (text.slice(start, start + exact.length) !== exact) {
    // The client's offsets disagree with the stored text: accept only if the quote occurs on this page,
    // using the occurrence nearest to the claimed start.
    let best = -1;
    for (let i = text.indexOf(exact); i !== -1; i = text.indexOf(exact, i + 1)) {
      if (best === -1 || Math.abs(i - input.start) < Math.abs(best - input.start)) best = i;
    }
    if (best === -1) throw new AnchorError('The selected text was not found on that page');
    start = best;
  }
  const end = start + exact.length;
  const quote = createQuoteSelector(text, start, end);
  const paragraph = paragraphNumber(text, start);
  const pageLabel = edition.pageLabels?.[input.pageIndex] ?? null;

  for (let attempt = 0; attempt < 10; attempt++) {
    const id = newAnchorId();
    try {
      insertAnchor(db, {
        id,
        editionId: edition.id,
        pageIndex: input.pageIndex,
        pageLabel,
        start,
        end,
        exact: quote.exact,
        prefix: quote.prefix,
        suffix: quote.suffix,
        paragraph,
        rects: input.rects,
        status: 'ok',
        createdBy: viewer.id,
      });
      return { id, citeKey: formatCiteKey({ citekey: work.citekey, anchorId: id }) };
    } catch (err) {
      if (!(err instanceof Error) || !/already exists|UNIQUE/i.test(err.message)) throw err;
    }
  }
  throw new AnchorError('Could not allocate an anchor id');
}

export function savePositionForViewer(
  db: HoardDb,
  viewer: Viewer,
  input: { editionId: string; pageIndex: number; scroll: number },
): boolean {
  const edition = getEdition(db, input.editionId);
  if (!edition || !canView(viewer, edition)) return false;
  if (edition.pageCount !== null && input.pageIndex >= edition.pageCount) return false;
  upsertReadingPosition(db, { userId: viewer.id, editionId: edition.id, pageIndex: input.pageIndex, scroll: input.scroll });
  return true;
}

/**
 * Owner-only: set an anchor's status. The reader flags `orphaned` when the passage cannot be found in the file and
 * flips it back to `ok` when a later load resolves it again (e.g. after the PDF was replaced by a better scan).
 */
export function setAnchorStatusForViewer(db: HoardDb, viewer: Viewer, anchorId: string, status: 'ok' | 'orphaned'): boolean {
  if (viewer.role !== 'owner') return false;
  const anchor = getAnchor(db, anchorId);
  if (!anchor) return false;
  const edition = getEdition(db, anchor.editionId);
  if (!edition || !canView(viewer, edition)) return false;
  db.update(schema.anchors).set({ status }).where(eq(schema.anchors.id, anchor.id)).run();
  return true;
}

export function markAnchorOrphanedForViewer(db: HoardDb, viewer: Viewer, anchorId: string): boolean {
  return setAnchorStatusForViewer(db, viewer, anchorId, 'orphaned');
}

export interface ReaderAnchorMarker {
  id: string;
  pageIndex: number;
  start: number;
  end: number;
  citedBy: { title: string; href: string }[];
  /** Only ever true for the owner: other viewers are not shown orphaned anchors at all. */
  orphaned: boolean;
}

/**
 * Margin markers for an edition. Members get healthy anchors only; the owner also gets orphaned ones, flagged, so a
 * passage that went missing is still visible (in a distinct style) and can be repaired.
 */
export function listReaderMarkers(db: HoardDb, viewer: Viewer, editionId: string): ReaderAnchorMarker[] {
  return listAnchorsForEdition(db, editionId)
    .filter((a) => a.status === 'ok' || viewer.role === 'owner')
    .map((a) => {
      const seen = new Set<string>();
      const citedBy: { title: string; href: string }[] = [];
      for (const c of listCitationsForAnchor(db, a.id)) {
        if (seen.has(c.note.id) || !canView(viewer, c.note)) continue;
        seen.add(c.note.id);
        citedBy.push({ title: c.note.title, href: `/n/${c.note.slug.split('/').map(encodeURIComponent).join('/')}` });
      }
      return { id: a.id, pageIndex: a.pageIndex, start: a.start, end: a.end, citedBy, orphaned: a.status === 'orphaned' };
    });
}

