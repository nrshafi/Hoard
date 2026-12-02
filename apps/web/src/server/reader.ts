/**
 * Reader server functions: load an edition for reading, create anchors (the cite flow), save reading position,
 * flag orphaned anchors. Every function requires a viewer and checks canView on the edition; ids from the client
 * are never trusted beyond being lookup keys.
 */
import { createServerFn } from '@tanstack/react-start';
import { notFound } from '@tanstack/react-router';
import { canView,type TextQuoteSelector } from '@hoard/core';
import {
getEdition,
getReadingPosition,
getWorkById,
listAnchorsForEdition,
listWorks,
} from '@hoard/db';
import { z } from 'zod';
import { getServerContext,requireViewer } from './context';
import {
AnchorError,
createAnchorForViewer,
listReaderMarkers,
savePositionForViewer,
setAnchorStatusForViewer,
type ReaderAnchorMarker,
} from './reader-core';

export interface ReaderData {
  edition: { id: string; label: string | null; pageCount: number | null };
  work: { citekey: string; title: string; subtitle: string | null };
  authors: { id: string; name: string }[];
  pageLabels: (string | null)[] | null;
  anchors: ReaderAnchorMarker[];
  position: { pageIndex: number; scroll: number } | null;
  focusAnchor: {
    id: string;
    pageIndex: number;
    start: number;
    end: number;
    quote: TextQuoteSelector;
    /** Stored status is orphaned (the owner's reader restores it to ok when the passage resolves). */
    orphaned: boolean;
  } | null;
  /** Only the owner can flag anchors as orphaned. */
  canFlagOrphans: boolean;
}

export const getReaderData = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      editionId: z.string().min(1).max(100),
      anchorId: z.string().min(1).max(100).optional(),
    }),
  )
  .handler(async ({ data }): Promise<ReaderData> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const edition = getEdition(db, data.editionId);
    if (!edition || !canView(viewer, edition)) throw notFound();
    const work = getWorkById(db, edition.workId);
    if (!work) throw notFound();

    const authors = listWorks(db).find((w) => w.id === work.id)?.authors ?? [];

    const anchorRows = listAnchorsForEdition(db, edition.id);
    const anchors = listReaderMarkers(db, viewer, edition.id);

    // Only an anchor that belongs to THIS (visible) edition can be focused.
    const focus = data.anchorId ? anchorRows.find((a) => a.id === data.anchorId) : undefined;
    const pos = getReadingPosition(db, viewer.id, edition.id);

    return {
      edition: { id: edition.id, label: edition.label, pageCount: edition.pageCount },
      work: { citekey: work.citekey, title: work.title, subtitle: work.subtitle },
      authors,
      pageLabels: edition.pageLabels ?? null,
      anchors,
      position: pos ? { pageIndex: pos.pageIndex, scroll: pos.scroll } : null,
      focusAnchor: focus
        ? {
            id: focus.id,
            pageIndex: focus.pageIndex,
            start: focus.start,
            end: focus.end,
            quote: { exact: focus.exact, prefix: focus.prefix, suffix: focus.suffix },
            orphaned: focus.status === 'orphaned',
          }
        : null,
      canFlagOrphans: viewer.role === 'owner',
    };
  });

const MAX_QUOTE = 8000;

const createAnchorSchema = z
  .object({
    editionId: z.string().min(1).max(100),
    pageIndex: z.number().int().min(0).max(100_000),
    start: z.number().int().min(0).max(10_000_000),
    end: z.number().int().min(0).max(10_000_000),
    quote: z.object({
      exact: z.string().min(1).max(MAX_QUOTE),
      prefix: z.string().max(500),
      suffix: z.string().max(500),
    }),
    rects: z
      .array(
        z.object({
          x: z.number().finite().min(-0.5).max(1.5),
          y: z.number().finite().min(-0.5).max(1.5),
          w: z.number().finite().min(0).max(2),
          h: z.number().finite().min(0).max(2),
        }),
      )
      .max(300),
    paragraph: z.number().int().min(0).max(100_000).optional(),
  })
  .refine((v) => v.end > v.start, { message: 'Empty selection' });

export const createAnchor = createServerFn({ method: 'POST' })
  .validator(createAnchorSchema)
  .handler(async ({ data }): Promise<string> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    try {
      return createAnchorForViewer(db, viewer, data).citeKey;
    } catch (err) {
      if (err instanceof AnchorError) throw new Error(err.message);
      throw err;
    }
  });

export const saveReadingPosition = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      editionId: z.string().min(1).max(100),
      pageIndex: z.number().int().min(0).max(100_000),
      scroll: z.number().finite().min(0).max(1_000_000),
    }),
  )
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    return { ok: savePositionForViewer(db, viewer, data) };
  });

export const markAnchorOrphaned = createServerFn({ method: 'POST' })
  .validator(z.object({ anchorId: z.string().min(1).max(100), status: z.enum(['ok', 'orphaned']).default('orphaned') }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    return { ok: setAnchorStatusForViewer(db, viewer, data.anchorId, data.status) };
  });
