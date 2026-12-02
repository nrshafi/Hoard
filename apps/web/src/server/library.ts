/**
 * Library server functions: works list, work page, person page, recent reading.
 *
 * Visibility model (all functions require a signed-in viewer):
 *  - an edition is visible when canView(viewer, edition);
 *  - a work is visible per ./work-visibility (an edition the viewer can view, or a viewable note whose author can
 *    view an edition; the owner sees every work). Invisible works are a 404, same as missing ones;
 *  - only visible editions, anchors on visible editions and visible citing notes are ever returned.
 */
import { createServerFn } from '@tanstack/react-start';
import { notFound } from '@tanstack/react-router';
import { canView } from '@hoard/core';
import {
eq,listRecentReading,
listWorks,
schema
} from '@hoard/db';
import { z } from 'zod';
import { getServerContext,requireViewer } from './context';
import { viewableEditionsByWork,visibleWorkIdsFor } from './work-visibility';
import {
toLibraryWork,
loadWorkPage,
loadPersonPage
} from './library-core';
import type {
LibraryWork,WorkPage,
PersonPage,
RecentReadingItem
} from './library-core';
export type {
  NoteRef,
  LibraryWork,
  WorkEdition,
  WorkAnchor,
  WorkPage,
  PersonPage,
  RecentReadingItem,
} from './library-core';

export const getLibrary = createServerFn({ method: 'GET' }).handler(async (): Promise<{ works: LibraryWork[] }> => {
  const viewer = await requireViewer();
  const { db } = getServerContext();
  const editions = viewableEditionsByWork(db, viewer);
  const visible = visibleWorkIdsFor(db, viewer);
  const works: LibraryWork[] = [];
  for (const w of listWorks(db)) {
    if (visible.has(w.id)) works.push(toLibraryWork(w, editions.get(w.id)?.length ?? 0));
  }
  return { works };
});

export const getWorkPage = createServerFn({ method: 'GET' })
  .validator(z.object({ citekey: z.string().min(1).max(200) }))
  .handler(async ({ data }): Promise<WorkPage> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const page = loadWorkPage(db, viewer, data.citekey);
    if (!page) throw notFound();
    return page;
  });

export const getPersonPage = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.string().min(1).max(100) }))
  .handler(async ({ data }): Promise<PersonPage> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const page = loadPersonPage(db, viewer, data.id);
    if (!page) throw notFound();
    return page;
  });

/** The signed-in viewer's most recently read editions (only ones they can still view). */
export const getRecentReading = createServerFn({ method: 'GET' }).handler(async (): Promise<RecentReadingItem[]> => {
  const viewer = await requireViewer();
  const { db } = getServerContext();
  const out: RecentReadingItem[] = [];
  for (const pos of listRecentReading(db, viewer.id, 12)) {
    const row = db
      .select({ e: schema.editions, w: schema.works })
      .from(schema.editions)
      .innerJoin(schema.works, eq(schema.works.id, schema.editions.workId))
      .where(eq(schema.editions.id, pos.editionId))
      .get();
    if (!row || !canView(viewer, row.e)) continue;
    out.push({
      editionId: row.e.id,
      workTitle: row.w.title,
      citekey: row.w.citekey,
      editionLabel: row.e.label,
      pageIndex: pos.pageIndex,
      pageLabel: row.e.pageLabels?.[pos.pageIndex] ?? null,
      pageCount: row.e.pageCount,
      updatedAt: pos.updatedAt,
    });
    if (out.length === 5) break;
  }
  return out;
});
