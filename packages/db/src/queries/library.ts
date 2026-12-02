import { and, asc, desc, eq, gte, lte, or, sql } from 'drizzle-orm';
import type { Visibility } from '@hoard/core';
import type { HoardDb } from '../client.ts';
import { SNIPPET_END, SNIPPET_START, buildMatchQuery } from '../fts.ts';
import { newShortId } from '../id.ts';
import {
  anchors,
  citations,
  editionPages,
  editions,
  notes,
  people,
  readingPositions,
  workPeople,
  works,
  type PersonRole,
} from '../schema/index.ts';
import { noteSummaryColumns, type NoteSummary } from './notes.ts';

export type WorkRow = typeof works.$inferSelect;
export type PersonRow = typeof people.$inferSelect;
export type EditionRow = typeof editions.$inferSelect;
export type AnchorRow = typeof anchors.$inferSelect;
export type AnchorInsert = Omit<typeof anchors.$inferInsert, 'id' | 'createdAt'> & { id?: string; createdAt?: number };

export function getWorkByCitekey(db: HoardDb, key: string): WorkRow | undefined {
  return db.select().from(works).where(eq(works.citekey, key)).get();
}

export function getWorkById(db: HoardDb, id: string): WorkRow | undefined {
  return db.select().from(works).where(eq(works.id, id)).get();
}

export interface WorkListItem extends WorkRow {
  /** All linked people in position order. */
  people: { id: string; name: string; role: PersonRole }[];
  authors: { id: string; name: string }[];
  editionCount: number;
}

/** All works ordered by title, with their people and edition counts. Editions' visibility is NOT applied to the count. */
export function listWorks(db: HoardDb): WorkListItem[] {
  const rows = db.select().from(works).orderBy(asc(works.title)).all();
  const links = db
    .select({ workId: workPeople.workId, id: people.id, name: people.name, role: workPeople.role, position: workPeople.position })
    .from(workPeople)
    .innerJoin(people, eq(people.id, workPeople.personId))
    .orderBy(asc(workPeople.position), asc(people.name))
    .all();
  const counts = new Map(
    db
      .select({ workId: editions.workId, n: sql<number>`count(*)` })
      .from(editions)
      .groupBy(editions.workId)
      .all()
      .map((r) => [r.workId, r.n] as const),
  );
  return rows.map((w) => {
    const ppl = links.filter((l) => l.workId === w.id).map(({ id, name, role }) => ({ id, name, role }));
    return { ...w, people: ppl, authors: ppl.filter((p) => p.role === 'author').map(({ id, name }) => ({ id, name })), editionCount: counts.get(w.id) ?? 0 };
  });
}

export interface PersonWithWorks extends PersonRow {
  works: Record<PersonRole, WorkRow[]>;
}

export function getPerson(db: HoardDb, id: string): PersonWithWorks | undefined {
  const person = db.select().from(people).where(eq(people.id, id)).get();
  if (!person) return undefined;
  const rows = db
    .select({ role: workPeople.role, work: works })
    .from(workPeople)
    .innerJoin(works, eq(works.id, workPeople.workId))
    .where(eq(workPeople.personId, id))
    .orderBy(asc(works.year), asc(works.title))
    .all();
  const grouped: Record<PersonRole, WorkRow[]> = { author: [], translator: [], editor: [] };
  for (const r of rows) grouped[r.role].push(r.work);
  return { ...person, works: grouped };
}

export function getEdition(db: HoardDb, id: string): EditionRow | undefined {
  return db.select().from(editions).where(eq(editions.id, id)).get();
}

export function listEditionsForWork(db: HoardDb, workId: string): EditionRow[] {
  return db.select().from(editions).where(eq(editions.workId, workId)).orderBy(desc(editions.isDefault), asc(editions.createdAt)).all();
}


/** Page texts for an edition, `fromIndex`..`toIndex` inclusive (0-based), ordered by page. */
export function getEditionPages(
  db: HoardDb,
  editionId: string,
  fromIndex?: number,
  toIndex?: number,
): { pageIndex: number; text: string }[] {
  return db
    .select({ pageIndex: editionPages.pageIndex, text: editionPages.text })
    .from(editionPages)
    .where(
      and(
        eq(editionPages.editionId, editionId),
        fromIndex === undefined ? undefined : gte(editionPages.pageIndex, fromIndex),
        toIndex === undefined ? undefined : lte(editionPages.pageIndex, toIndex),
      ),
    )
    .orderBy(asc(editionPages.pageIndex))
    .all();
}

/** Replace all page text of an edition (FTS follows via triggers), in one transaction. */
export function replaceEditionPages(db: HoardDb, editionId: string, pages: string[]): void {
  db.transaction((tx) => {
    tx.delete(editionPages).where(eq(editionPages.editionId, editionId)).run();
    for (let i = 0; i < pages.length; i += 200) {
      const chunk = pages.slice(i, i + 200).map((text, j) => ({ editionId, pageIndex: i + j, text }));
      tx.insert(editionPages).values(chunk).run();
    }
    tx.update(editions).set({ pageCount: pages.length }).where(eq(editions.id, editionId)).run();
  });
}

export interface PageSearchHit {
  editionId: string;
  pageIndex: number;
  /** Plain-text excerpt with SNIPPET_START / SNIPPET_END markers (\u0001 / \u0002). Escape before use. */
  snippet: string;
  rank: number;
  workId: string;
  citekey: string;
  workTitle: string;
  ownerId: string;
  visibility: Visibility;
  sharedWith: string[];
}

/** Full-text search over book pages. Returns edition ownership fields: callers MUST filter with canView(edition). */
export function searchPages(db: HoardDb, q: string, limit = 20, offset = 0): PageSearchHit[] {
  const match = buildMatchQuery(q);
  if (!match) return [];
  return db
    .all<Omit<PageSearchHit, 'sharedWith'> & { sharedWith: string | null }>(sql`
      SELECT ep.edition_id AS editionId, ep.page_index AS pageIndex,
             snippet(pages_fts, 0, ${SNIPPET_START}, ${SNIPPET_END}, '…', 24) AS snippet,
             bm25(pages_fts) AS rank,
             w.id AS workId, w.citekey AS citekey, w.title AS workTitle,
             e.owner_id AS ownerId, e.visibility AS visibility, e.shared_with AS sharedWith
      FROM pages_fts
      JOIN edition_pages ep ON ep.rowid = pages_fts.rowid
      JOIN editions e ON e.id = ep.edition_id
      JOIN works w ON w.id = e.work_id
      WHERE pages_fts MATCH ${match}
      ORDER BY rank
      LIMIT ${limit} OFFSET ${offset}
    `)
    .map((r) => ({ ...r, sharedWith: r.sharedWith ? (JSON.parse(r.sharedWith) as string[]) : [] }));
}

export function getAnchor(db: HoardDb, id: string): AnchorRow | undefined {
  return db.select().from(anchors).where(eq(anchors.id, id)).get();
}

export function listAnchorsForEdition(db: HoardDb, editionId: string): AnchorRow[] {
  return db.select().from(anchors).where(eq(anchors.editionId, editionId)).orderBy(asc(anchors.pageIndex), asc(anchors.start)).all();
}

export function listAnchorsForWork(db: HoardDb, workId: string): AnchorRow[] {
  return db
    .select({ a: anchors })
    .from(anchors)
    .innerJoin(editions, eq(editions.id, anchors.editionId))
    .where(eq(editions.workId, workId))
    .orderBy(asc(anchors.editionId), asc(anchors.pageIndex), asc(anchors.start))
    .all()
    .map((r) => r.a);
}

/** Insert an anchor; generates a 6-char id (retrying on collision) when `id` is omitted. Returns the stored row. */
export function insertAnchor(db: HoardDb, input: AnchorInsert): AnchorRow {
  const createdAt = input.createdAt ?? Date.now();
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = input.id ?? newShortId();
    const rows = db
      .insert(anchors)
      .values({ ...input, id, createdAt })
      .onConflictDoNothing()
      .returning()
      .all();
    if (rows[0]) return rows[0];
    if (input.id) throw new Error(`Anchor id already exists: ${input.id}`);
  }
  throw new Error('Could not allocate a unique anchor id');
}

export function upsertReadingPosition(
  db: HoardDb,
  pos: { userId: string; editionId: string; pageIndex: number; scroll?: number; updatedAt?: number },
): void {
  const values = { pageIndex: pos.pageIndex, scroll: pos.scroll ?? 0, updatedAt: pos.updatedAt ?? Date.now() };
  db.insert(readingPositions)
    .values({ userId: pos.userId, editionId: pos.editionId, ...values })
    .onConflictDoUpdate({ target: [readingPositions.userId, readingPositions.editionId], set: values })
    .run();
}

export function getReadingPosition(db: HoardDb, userId: string, editionId: string) {
  return db
    .select()
    .from(readingPositions)
    .where(and(eq(readingPositions.userId, userId), eq(readingPositions.editionId, editionId)))
    .get();
}

/** Most recently read editions for a user. */
export function listRecentReading(db: HoardDb, userId: string, limit = 5) {
  return db
    .select()
    .from(readingPositions)
    .where(eq(readingPositions.userId, userId))
    .orderBy(sql`${readingPositions.updatedAt} DESC`)
    .limit(limit)
    .all();
}

export interface CitationWithNote {
  id: string;
  citekey: string;
  workId: string | null;
  editionId: string | null;
  anchorId: string | null;
  locator: { label: string; value: string } | null;
  raw: string;
  note: NoteSummary;
}

function citationSelect(db: HoardDb) {
  return db
    .select({
      id: citations.id,
      citekey: citations.citekey,
      workId: citations.workId,
      editionId: citations.editionId,
      anchorId: citations.anchorId,
      locator: citations.locator,
      raw: citations.raw,
      note: noteSummaryColumns,
    })
    .from(citations)
    .innerJoin(notes, eq(notes.id, citations.noteId));
}

/** Citations of a work (matched by work_id or by the work's citekey), with the citing note's summary for canView. */
export function listCitationsForWork(db: HoardDb, workId: string): CitationWithNote[] {
  const work = getWorkById(db, workId);
  return citationSelect(db)
    .where(or(eq(citations.workId, workId), work ? eq(citations.citekey, work.citekey) : undefined))
    .orderBy(asc(notes.title), asc(citations.id))
    .all();
}

export function listCitationsForAnchor(db: HoardDb, anchorId: string): CitationWithNote[] {
  return citationSelect(db).where(eq(citations.anchorId, anchorId)).orderBy(asc(notes.title), asc(citations.id)).all();
}

/** Distinct notes citing a work. Filter with canView. */
export function listNotesCitingWork(db: HoardDb, workId: string): NoteSummary[] {
  const seen = new Set<string>();
  const out: NoteSummary[] = [];
  for (const c of listCitationsForWork(db, workId)) {
    if (seen.has(c.note.id)) continue;
    seen.add(c.note.id);
    out.push(c.note);
  }
  return out;
}

/** Distinct notes citing any work the person is linked to (any role). Filter with canView. */
export function listNotesCitingPerson(db: HoardDb, personId: string): NoteSummary[] {
  const rows = db
    .selectDistinct(noteSummaryColumns)
    .from(citations)
    .innerJoin(works, or(eq(citations.workId, works.id), eq(citations.citekey, works.citekey)))
    .innerJoin(workPeople, and(eq(workPeople.workId, works.id), eq(workPeople.personId, personId)))
    .innerJoin(notes, eq(notes.id, citations.noteId))
    .orderBy(asc(notes.title))
    .all();
  return rows;
}
