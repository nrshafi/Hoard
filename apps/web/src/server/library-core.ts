/** Server-only helpers for ./library.ts. Never import from client code (pulls in server-only packages). */
import { createServerFn } from '@tanstack/react-start';
import { notFound } from '@tanstack/react-router';
import { canView, type Viewer } from '@hoard/core';
import {
  eq,
  getNoteByPath,
  getReadingPosition,
  getPerson,
  getWorkByCitekey,
  listAnchorsForWork,
  listCitationsForAnchor,
  listEditionsForWork,
  listNotesCitingPerson,
  listNotesCitingWork,
  listRecentReading,
  listWorks,
  schema,
  type HoardDb,
  type NoteSummary,
  type WorkListItem,
  type WorkRow,
} from '@hoard/db';
import { z } from 'zod';
import { viewableEditionsByWork, visibleWorkIdsFor } from './work-visibility';

export interface NoteRef {
  id: string;
  slug: string;
  title: string;
  href: string;
}

export interface LibraryWork {
  id: string;
  citekey: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  authors: { id: string; name: string }[];
  /** Editions the viewer can open. */
  editionCount: number;
}

export const toRef = (n: NoteSummary): NoteRef => ({
  id: n.id,
  slug: n.slug,
  title: n.title,
  href: `/n/${n.slug.split('/').map(encodeURIComponent).join('/')}`,
});

export function visibleNotes(viewer: Viewer, notes: NoteSummary[]): NoteSummary[] {
  return notes.filter((n) => canView(viewer, n));
}

export function toLibraryWork(w: WorkListItem | (WorkRow & { authors: { id: string; name: string }[] }), editionCount: number): LibraryWork {
  return {
    id: w.id,
    citekey: w.citekey,
    title: w.title,
    subtitle: w.subtitle,
    year: w.year,
    authors: w.authors,
    editionCount,
  };
}

export interface WorkEdition {
  id: string;
  label: string | null;
  publisher: string | null;
  isbn: string | null;
  language: string | null;
  pageCount: number | null;
  isDefault: boolean;
  lastPageIndex: number | null;
}

export interface WorkAnchor {
  id: string;
  editionId: string;
  editionLabel: string | null;
  pageIndex: number;
  pageLabel: string | null;
  paragraph: number | null;
  exact: string;
  status: 'ok' | 'orphaned';
  citedBy: NoteRef[];
}

export interface WorkPage {
  work: {
    id: string;
    citekey: string;
    title: string;
    subtitle: string | null;
    year: number | null;
    language: string | null;
  };
  people: { id: string; name: string; role: string }[];
  editions: WorkEdition[];
  anchors: WorkAnchor[];
  citingNotes: NoteRef[];
  /** The work's own vault note, only when the viewer can view that note. */
  note: { slug: string; title: string; html: string } | null;
}

export function loadWorkPage(db: HoardDb, viewer: Viewer, citekey: string): WorkPage | null {
  const work = getWorkByCitekey(db, citekey);
  if (!work) return null;

  const editions = listEditionsForWork(db, work.id).filter((e) => canView(viewer, e));
  const citing = visibleNotes(viewer, listNotesCitingWork(db, work.id));
  if (!visibleWorkIdsFor(db, viewer).has(work.id)) return null;

  const editionById = new Map(editions.map((e) => [e.id, e]));
  const anchors: WorkAnchor[] = listAnchorsForWork(db, work.id)
    .filter((a) => editionById.has(a.editionId))
    .map((a) => {
      const seen = new Set<string>();
      const citedBy: NoteRef[] = [];
      for (const c of listCitationsForAnchor(db, a.id)) {
        if (seen.has(c.note.id) || !canView(viewer, c.note)) continue;
        seen.add(c.note.id);
        citedBy.push(toRef(c.note));
      }
      return {
        id: a.id,
        editionId: a.editionId,
        editionLabel: editionById.get(a.editionId)?.label ?? null,
        pageIndex: a.pageIndex,
        pageLabel: a.pageLabel,
        paragraph: a.paragraph,
        exact: a.exact,
        status: a.status,
        citedBy,
      };
    });

  const links = listWorks(db).find((w) => w.id === work.id)?.people ?? [];

  let note: WorkPage['note'] = null;
  if (work.notePath) {
    const row = getNoteByPath(db, work.notePath);
    if (row && canView(viewer, row)) note = { slug: row.slug, title: row.title, html: row.html };
  }

  return {
    work: {
      id: work.id,
      citekey: work.citekey,
      title: work.title,
      subtitle: work.subtitle,
      year: work.year,
      language: work.language,
    },
    people: links,
    editions: editions.map((e) => ({
      id: e.id,
      label: e.label,
      publisher: e.publisher,
      isbn: e.isbn,
      language: e.language,
      pageCount: e.pageCount,
      isDefault: e.isDefault,
      lastPageIndex: getReadingPosition(db, viewer.id, e.id)?.pageIndex ?? null,
    })),
    anchors,
    citingNotes: citing.map(toRef),
    note,
  };
}

export interface PersonPage {
  person: { id: string; name: string; nameVariants: string[]; wikidataId: string | null };
  works: { role: string; works: LibraryWork[] }[];
  citingNotes: NoteRef[];
  note: { slug: string; title: string; html: string } | null;
}

export function loadPersonPage(db: HoardDb, viewer: Viewer, personId: string): PersonPage | null {
  const person = getPerson(db, personId);
  if (!person) return null;

  const editions = viewableEditionsByWork(db, viewer);
  const visibleIds = visibleWorkIdsFor(db, viewer);
  const listed = new Map(listWorks(db).map((w) => [w.id, w]));
  const groups: PersonPage['works'] = [];
  const visibleWorkIds = new Set<string>();
  for (const role of ['author', 'translator', 'editor'] as const) {
    const out: LibraryWork[] = [];
    for (const w of person.works[role]) {
      const count = editions.get(w.id)?.length ?? 0;
      if (!visibleIds.has(w.id)) continue;
      const item = listed.get(w.id);
      out.push(toLibraryWork({ ...w, authors: item?.authors ?? [] }, count));
      visibleWorkIds.add(w.id);
    }
    if (out.length) groups.push({ role, works: out });
  }

  const citingNotes = visibleNotes(viewer, listNotesCitingPerson(db, person.id));
  // A person with no work visible to this viewer is indistinguishable from a missing one.
  if (viewer.role !== 'owner' && visibleWorkIds.size === 0) return null;

  let note: PersonPage['note'] = null;
  if (person.notePath) {
    const row = getNoteByPath(db, person.notePath);
    if (row && canView(viewer, row)) note = { slug: row.slug, title: row.title, html: row.html };
  }

  return {
    person: {
      id: person.id,
      name: person.name,
      nameVariants: person.nameVariants,
      wikidataId: person.wikidataId,
    },
    works: groups,
    citingNotes: citingNotes.map(toRef),
    note,
  };
}

export interface RecentReadingItem {
  editionId: string;
  workTitle: string;
  citekey: string;
  editionLabel: string | null;
  pageIndex: number;
  pageLabel: string | null;
  pageCount: number | null;
  updatedAt: number;
}
