import { createServerFn } from '@tanstack/react-start';
import { canView } from '@hoard/core';
import {
inArray,
schema,
searchNotes,
searchPages
} from '@hoard/db';
import { z } from 'zod';
import { getServerContext,requireViewer } from './context';
import {
formatSearchSnippet
} from './search-core';
import type {
NoteSearchResult,EditionSearchGroup,
SearchAllResult
} from './search-core';
export type {
  NoteSearchResult,
  PageSearchHitItem,
  EditionSearchGroup,
  SearchAllResult,
} from './search-core';

export const searchAll = createServerFn({ method: 'GET' })
  .validator(z.object({ q: z.string().trim().max(200) }))
  .handler(async ({ data }): Promise<SearchAllResult> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const q = data.q.trim();
    if (!q) {
      return { notes: [], editions: [], totalNotes: 0, totalPages: 0 };
    }

    // Over-fetch and paginate so private items cannot crowd out viewable results.
    const noteLimit = 30;
    const noteHits: NoteSearchResult[] = [];
    for (let offset = 0; offset < 500 && noteHits.length < noteLimit; offset += 100) {
      const batch = searchNotes(db, q, 100, offset);
      if (batch.length === 0) break;
      for (const hit of batch) {
        if (!canView(viewer, hit)) continue;
        noteHits.push({
          id: hit.id,
          slug: hit.slug,
          title: hit.title,
          type: hit.type,
          visibility: hit.visibility,
          tags: hit.tags,
          mtime: hit.mtime,
          snippetHtml: formatSearchSnippet(hit.snippet),
        });
        if (noteHits.length >= noteLimit) break;
      }
      if (batch.length < 100) break;
    }

    const pageLimit = 40;
    const rawPageHits = [];
    for (let offset = 0; offset < 600 && rawPageHits.length < pageLimit; offset += 100) {
      const batch = searchPages(db, q, 100, offset);
      if (batch.length === 0) break;
      for (const hit of batch) {
        if (!canView(viewer, hit)) continue;
        rawPageHits.push(hit);
        if (rawPageHits.length >= pageLimit) break;
      }
      if (batch.length < 100) break;
    }

    const editionIds = Array.from(new Set(rawPageHits.map((h) => h.editionId)));
    const editionMeta = new Map<string, { label: string | null; pageLabels: (string | null)[] | null }>();
    if (editionIds.length > 0) {
      for (const e of db
        .select({
          id: schema.editions.id,
          label: schema.editions.label,
          pageLabels: schema.editions.pageLabels,
        })
        .from(schema.editions)
        .where(inArray(schema.editions.id, editionIds))
        .all()) {
        editionMeta.set(e.id, { label: e.label, pageLabels: e.pageLabels });
      }
    }

    const grouped = new Map<string, EditionSearchGroup>();
    for (const hit of rawPageHits) {
      const meta = editionMeta.get(hit.editionId);
      const pageLabel = meta?.pageLabels?.[hit.pageIndex] ?? null;
      let group = grouped.get(hit.editionId);
      if (!group) {
        group = {
          editionId: hit.editionId,
          editionLabel: meta?.label ?? null,
          workId: hit.workId,
          citekey: hit.citekey,
          workTitle: hit.workTitle,
          hits: [],
        };
        grouped.set(hit.editionId, group);
      }
      group.hits.push({
        pageIndex: hit.pageIndex,
        pageLabel,
        snippetHtml: formatSearchSnippet(hit.snippet),
      });
    }

    const editions = Array.from(grouped.values());
    return {
      notes: noteHits,
      editions,
      totalNotes: noteHits.length,
      totalPages: rawPageHits.length,
    };
  });
