import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Visibility } from '@hoard/core';
import type { HoardDb } from '../client.ts';
import { SNIPPET_END, SNIPPET_START, buildMatchQuery } from '../fts.ts';
import { newId } from '../id.ts';
import { citations, noteLinks, notes } from '../schema/index.ts';

export type NoteRow = typeof notes.$inferSelect;

/** Everything needed to list a note and run canView on it (no html/text bodies). */
export interface NoteSummary {
  id: string;
  path: string;
  slug: string;
  title: string;
  type: string;
  visibility: Visibility;
  ownerId: string;
  tags: string[];
  mtime: number;
}

export const noteSummaryColumns = {
  id: notes.id,
  path: notes.path,
  slug: notes.slug,
  title: notes.title,
  type: notes.type,
  visibility: notes.visibility,
  ownerId: notes.ownerId,
  tags: notes.tags,
  mtime: notes.mtime,
};

export interface NoteLinkInput {
  target: string;
  heading?: string | null;
  targetId?: string | null;
  embed?: boolean;
  /** Embeds: vault path of the file the target resolved to at index time. */
  resolvedPath?: string | null;
}

export interface NoteCitationInput {
  citekey: string;
  workId?: string | null;
  editionId?: string | null;
  anchorId?: string | null;
  locator?: { label: string; value: string } | null;
  raw?: string;
}

export interface NoteIndexData {
  path: string;
  slug: string;
  title: string;
  type?: string;
  visibility?: Visibility;
  ownerId: string;
  tags?: string[];
  aliases?: string[];
  frontmatter?: Record<string, unknown>;
  hash: string;
  html?: string;
  text?: string;
  mtime: number;
  indexedAt?: number;
  links?: NoteLinkInput[];
  citations?: NoteCitationInput[];
}

/**
 * Insert or update the note row for `data.path` and replace its links and citations, in one transaction.
 * The note id is stable across updates. Returns the note id.
 */
export function upsertNoteIndex(db: HoardDb, data: NoteIndexData): string {
  return db.transaction((tx) => {
    const existing = tx.select({ id: notes.id }).from(notes).where(eq(notes.path, data.path)).get();
    const id = existing?.id ?? newId();
    const values = {
      slug: data.slug,
      title: data.title,
      type: data.type ?? 'note',
      visibility: data.visibility ?? 'private',
      ownerId: data.ownerId,
      tags: data.tags ?? [],
      aliases: data.aliases ?? [],
      frontmatter: data.frontmatter ?? {},
      hash: data.hash,
      html: data.html ?? '',
      text: data.text ?? '',
      mtime: data.mtime,
      indexedAt: data.indexedAt ?? Date.now(),
    };
    if (existing) {
      tx.update(notes).set(values).where(eq(notes.id, id)).run();
    } else {
      tx.insert(notes).values({ id, path: data.path, ...values }).run();
    }
    tx.delete(noteLinks).where(eq(noteLinks.sourceId, id)).run();
    tx.delete(citations).where(eq(citations.noteId, id)).run();
    if (data.links?.length) {
      tx.insert(noteLinks)
        .values(
          data.links.map((l) => ({
            sourceId: id,
            target: l.target,
            heading: l.heading ?? null,
            targetId: l.targetId ?? null,
            embed: l.embed ?? false,
            resolvedPath: l.resolvedPath ?? null,
          })),
        )
        .run();
    }
    if (data.citations?.length) {
      tx.insert(citations)
        .values(
          data.citations.map((c) => ({
            id: newId(),
            noteId: id,
            citekey: c.citekey,
            workId: c.workId ?? null,
            editionId: c.editionId ?? null,
            anchorId: c.anchorId ?? null,
            locator: c.locator ?? null,
            raw: c.raw ?? '',
          })),
        )
        .run();
    }
    return id;
  });
}

/** Delete a note by vault path (links and citations cascade; FTS rows go via trigger). Returns true if a row existed. */
export function deleteNoteByPath(db: HoardDb, path: string): boolean {
  return db.delete(notes).where(eq(notes.path, path)).returning({ id: notes.id }).all().length > 0;
}

export function getNoteBySlug(db: HoardDb, slug: string): NoteRow | undefined {
  return db.select().from(notes).where(eq(notes.slug, slug)).get();
}

export function getNoteByPath(db: HoardDb, path: string): NoteRow | undefined {
  return db.select().from(notes).where(eq(notes.path, path)).get();
}

export function getNoteById(db: HoardDb, id: string): NoteRow | undefined {
  return db.select().from(notes).where(eq(notes.id, id)).get();
}

/** Newest first (by mtime). Callers must filter the result with canView (fields are included for that). */
export function listNotes(db: HoardDb, opts: { type?: string; limit?: number; offset?: number } = {}): NoteSummary[] {
  return db
    .select(noteSummaryColumns)
    .from(notes)
    .where(opts.type ? eq(notes.type, opts.type) : undefined)
    .orderBy(desc(notes.mtime), notes.path)
    .limit(opts.limit ?? 50)
    .offset(opts.offset ?? 0)
    .all();
}

/** Notes that link to `noteId` (distinct sources, excluding itself). Filter with canView. */
export function getBacklinks(db: HoardDb, noteId: string): NoteSummary[] {
  const sources = db
    .selectDistinct({ id: noteLinks.sourceId })
    .from(noteLinks)
    .where(and(eq(noteLinks.targetId, noteId)))
    .all()
    .map((r) => r.id)
    .filter((id) => id !== noteId);
  if (!sources.length) return [];
  return db.select(noteSummaryColumns).from(notes).where(inArray(notes.id, sources)).orderBy(notes.title).all();
}

/**
 * Fill note_links.target_id by matching `target` (case-insensitive) against note slug, slug basename, title and aliases.
 * Pass `sourceId` to only touch one note's outgoing links. Returns the number of rows changed.
 */
export function resolveNoteLinkTargets(db: HoardDb, sourceId?: string): number {
  const all = db.select({ id: notes.id, slug: notes.slug, title: notes.title, aliases: notes.aliases }).from(notes).all();
  const map = new Map<string, string>();
  const put = (key: string, id: string) => {
    const k = key.trim().toLowerCase();
    if (k && !map.has(k)) map.set(k, id);
  };
  for (const n of all) put(n.slug, n.id);
  for (const n of all) put(n.slug.split('/').pop() ?? '', n.id);
  for (const n of all) put(n.title, n.id);
  for (const n of all) for (const a of n.aliases) put(a, n.id);
  const links = db
    .select({ id: noteLinks.id, target: noteLinks.target, targetId: noteLinks.targetId })
    .from(noteLinks)
    .where(sourceId ? eq(noteLinks.sourceId, sourceId) : undefined)
    .all();
  let changed = 0;
  db.transaction((tx) => {
    for (const l of links) {
      const next = map.get(l.target.trim().toLowerCase().replace(/\.md$/, '')) ?? null;
      if (next !== l.targetId) {
        tx.update(noteLinks).set({ targetId: next }).where(eq(noteLinks.id, l.id)).run();
        changed++;
      }
    }
  });
  return changed;
}

export interface NoteSearchHit extends NoteSummary {
  /** Plain-text excerpt; matches wrapped in SNIPPET_START / SNIPPET_END (\u0001 / \u0002). Escape before use. */
  snippet: string;
  rank: number;
}

/**
 * Full-text search over title and text. Input is escaped, so any string is safe.
 * Over-fetch (and use `offset`) when the caller filters results with canView.
 */
export function searchNotes(db: HoardDb, q: string, limit = 20, offset = 0): NoteSearchHit[] {
  const match = buildMatchQuery(q);
  if (!match) return [];
  return db.all<NoteSearchHit>(sql`
    SELECT n.id AS id, n.path AS path, n.slug AS slug, n.title AS title, n.type AS type,
           n.visibility AS visibility, n.owner_id AS ownerId, n.tags AS tags, n.mtime AS mtime,
           snippet(notes_fts, 1, ${SNIPPET_START}, ${SNIPPET_END}, '…', 24) AS snippet,
           bm25(notes_fts, 5.0, 1.0) AS rank
    FROM notes_fts
    JOIN notes n ON n.rowid = notes_fts.rowid
    WHERE notes_fts MATCH ${match}
    ORDER BY rank
    LIMIT ${limit} OFFSET ${offset}
  `).map((r) => ({ ...r, tags: typeof r.tags === 'string' ? (JSON.parse(r.tags) as string[]) : r.tags }));
}
