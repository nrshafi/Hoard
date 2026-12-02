/**
 * Which works (title, authors, citekey) a viewer may know about. Server-only.
 *
 * A work is visible to a viewer when
 *  - the viewer is the archive owner, or
 *  - the viewer can view at least one of its editions, or
 *  - a note the viewer can view cites it AND that note's author can view one of its editions (or is the archive owner) (an author citing a work
 *    they cannot open does not make its metadata public: a member's private note citing a private book reveals
 *    nothing about the book to anyone).
 */
import { canView, type Viewer } from '@hoard/core';
import { eq, or, schema, type EditionRow, type HoardDb } from '@hoard/db';
import { loadViewerById } from '@hoard/worker';

/** workId -> editions the viewer can view. */
export function viewableEditionsByWork(db: HoardDb, viewer: Viewer): Map<string, EditionRow[]> {
  const map = new Map<string, EditionRow[]>();
  for (const e of db.select().from(schema.editions).all()) {
    if (!canView(viewer, e)) continue;
    const list = map.get(e.workId);
    if (list) list.push(e);
    else map.set(e.workId, [e]);
  }
  return map;
}

/** Ids of every work the viewer may see (see the module comment). */
export function visibleWorkIdsFor(db: HoardDb, viewer: Viewer): Set<string> {
  const all = db.select({ id: schema.works.id }).from(schema.works).all();
  if (viewer.role === 'owner') return new Set(all.map((w) => w.id));

  const visible = new Set<string>(viewableEditionsByWork(db, viewer).keys());

  const allEditions = db.select({ workId: schema.editions.workId, ownerId: schema.editions.ownerId, visibility: schema.editions.visibility, sharedWith: schema.editions.sharedWith }).from(schema.editions).all();
  const editionsByWork = new Map<string, typeof allEditions>();
  for (const e of allEditions) {
    const list = editionsByWork.get(e.workId);
    if (list) list.push(e);
    else editionsByWork.set(e.workId, [e]);
  }

  const authors = new Map<string, Viewer>();
  const authorOf = (id: string): Viewer => {
    let v = authors.get(id);
    if (!v) {
      v = loadViewerById(db, id);
      authors.set(id, v);
    }
    return v;
  };

  const cites = db
    .selectDistinct({
      workId: schema.works.id,
      noteId: schema.notes.id,
      ownerId: schema.notes.ownerId,
      visibility: schema.notes.visibility,
    })
    .from(schema.citations)
    .innerJoin(schema.works, or(eq(schema.citations.workId, schema.works.id), eq(schema.citations.citekey, schema.works.citekey)))
    .innerJoin(schema.notes, eq(schema.notes.id, schema.citations.noteId))
    .all();
  for (const c of cites) {
    if (visible.has(c.workId)) continue;
    if (!canView(viewer, c)) continue;
    const author = authorOf(c.ownerId);
    // The archive owner can view everything, including works that have no edition file yet.
    const authorSeesWork = author.role === 'owner' || (editionsByWork.get(c.workId) ?? []).some((e) => canView(author, e));
    if (authorSeesWork) visible.add(c.workId);
  }
  return visible;
}
