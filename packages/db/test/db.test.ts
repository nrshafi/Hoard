import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SNIPPET_END,
  SNIPPET_START,
  buildMatchQuery,
  createDb,
  createMemoryDb,
  deleteNoteByPath,
  getAnchor,
  getBacklinks,
  getEdition,
  getEditionPages,
  getNoteByPath,
  getNoteBySlug,
  getPerson,
  getReadingPosition,
  getWorkByCitekey,
  insertAnchor,
  listAnchorsForEdition,
  listAnchorsForWork,
  listCitationsForAnchor,
  listCitationsForWork,
  listNotes,
  listNotesCitingPerson,
  listNotesCitingWork,
  listWorks,
  replaceEditionPages,
  resolveNoteLinkTargets,
  schema,
  searchNotes,
  searchPages,
  upsertNoteIndex,
  upsertReadingPosition,
  type DbHandle,
  type NoteIndexData,
} from '../src/index.ts';

let h: DbHandle;
beforeEach(() => {
  h = createMemoryDb();
});
afterEach(() => h.close());

const note = (over: Partial<NoteIndexData> = {}): NoteIndexData => ({
  path: 'notes/a.md',
  slug: 'notes/a',
  title: 'Alpha',
  ownerId: 'u1',
  hash: 'h1',
  text: 'the quick brown fox',
  mtime: 1000,
  ...over,
});

function seedLibrary() {
  const { db } = h;
  db.insert(schema.people).values([
    { id: 'p1', name: 'Daniel Kahneman', createdAt: 1 },
    { id: 'p2', name: 'Translator T', createdAt: 1 },
  ]).run();
  db.insert(schema.works).values([
    { id: 'w1', citekey: 'kahneman2011', title: 'Thinking, Fast and Slow', year: 2011, createdAt: 1 },
    { id: 'w2', citekey: 'zzz1999', title: 'Another', year: 1999, createdAt: 1 },
  ]).run();
  db.insert(schema.workPeople).values([
    { workId: 'w1', personId: 'p1', role: 'author', position: 0 },
    { workId: 'w1', personId: 'p2', role: 'translator', position: 1 },
  ]).run();
  db.insert(schema.editions).values({ id: 'e1', workId: 'w1', filePath: 'books/k.pdf', ownerId: 'u1', visibility: 'family', createdAt: 1, isDefault: true }).run();
  db.insert(schema.editions).values({ id: 'e2', workId: 'w1', filePath: 'books/k2.pdf', ownerId: 'u1', createdAt: 2 }).run();
}

describe('createDb', () => {
  test('creates file db with pragmas and migrations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hoard-db-'));
    try {
      const f = createDb(join(dir, 'nested', 'hoard.sqlite'));
      expect(f.sqlite.query('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
      expect(f.sqlite.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
      expect(f.sqlite.query('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
      const tables = f.sqlite.query("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
      const names = tables.map((t) => t.name);
      for (const n of ['user', 'session', 'account', 'verification', 'invites', 'notes', 'note_links', 'people', 'works', 'work_people', 'editions', 'edition_pages', 'anchors', 'citations', 'reading_positions', 'notes_fts', 'pages_fts']) {
        expect(names).toContain(n);
      }
      f.close();
      const again = createDb(join(dir, 'nested', 'hoard.sqlite')); // re-open: migrations are idempotent
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('buildMatchQuery', () => {
  test('quotes terms and keeps prefix stars', () => {
    expect(buildMatchQuery('hello world')).toBe('"hello" "world"');
    expect(buildMatchQuery('rabin*')).toBe('"rabin"*');
    expect(buildMatchQuery('"-foo" AND')).toBe('"-foo" "AND"');
    expect(buildMatchQuery('  - " * ')).toBeNull();
  });
});

describe('notes', () => {
  test('upsert inserts, then updates keeping id; replaces links and citations', () => {
    const { db } = h;
    const id = upsertNoteIndex(db, note({ links: [{ target: 'B' }, { target: 'C', embed: true }], citations: [{ citekey: 'k1', raw: '[@k1]' }] }));
    const id2 = upsertNoteIndex(db, note({ hash: 'h2', title: 'Alpha 2', links: [{ target: 'D', heading: 'H' }], citations: [] }));
    expect(id2).toBe(id);
    expect(db.select().from(schema.noteLinks).all().map((l) => l.target)).toEqual(['D']);
    expect(db.select().from(schema.citations).all()).toEqual([]);
    expect(getNoteByPath(db, 'notes/a.md')?.title).toBe('Alpha 2');
    expect(getNoteBySlug(db, 'notes/a')?.hash).toBe('h2');
  });

  test('upsert is atomic: a failing insert leaves the old links in place', () => {
    const { db } = h;
    upsertNoteIndex(db, note({ links: [{ target: 'B' }] }));
    expect(() => upsertNoteIndex(db, note({ links: [{ target: 'X', targetId: 'does-not-exist' }] }))).toThrow();
    expect(db.select().from(schema.noteLinks).all().map((l) => l.target)).toEqual(['B']);
  });

  test('delete cascades and clears FTS', () => {
    const { db } = h;
    upsertNoteIndex(db, note({ links: [{ target: 'B' }], citations: [{ citekey: 'k' }] }));
    expect(searchNotes(db, 'fox')).toHaveLength(1);
    expect(deleteNoteByPath(db, 'notes/a.md')).toBe(true);
    expect(deleteNoteByPath(db, 'notes/a.md')).toBe(false);
    expect(db.select().from(schema.noteLinks).all()).toEqual([]);
    expect(db.select().from(schema.citations).all()).toEqual([]);
    expect(searchNotes(db, 'fox')).toEqual([]);
  });

  test('FTS follows updates', () => {
    const { db } = h;
    upsertNoteIndex(db, note());
    upsertNoteIndex(db, note({ text: 'a lazy dog', hash: 'h2' }));
    expect(searchNotes(db, 'fox')).toEqual([]);
    expect(searchNotes(db, 'dog')).toHaveLength(1);
  });

  test('searchNotes: snippet markers, prefix, diacritics, title match', () => {
    const { db } = h;
    upsertNoteIndex(db, note({ title: 'Rabin notes', text: 'Michael Rabin proposed randomized algorithms. Café culture.' }));
    const [hit] = searchNotes(db, 'randomized');
    expect(hit?.snippet).toContain(`${SNIPPET_START}randomized${SNIPPET_END}`);
    expect(hit?.ownerId).toBe('u1');
    expect(hit?.visibility).toBe('private');
    expect(searchNotes(db, 'rab*')).toHaveLength(1);
    expect(searchNotes(db, 'cafe')).toHaveLength(1);
    expect(searchNotes(db, 'Rabin')).toHaveLength(1);
  });

  test('searchNotes never throws on hostile input', () => {
    const { db } = h;
    upsertNoteIndex(db, note());
    for (const q of ['"', '-foo', 'AND', 'OR', 'NOT', 'NEAR(', 'rabin*', '*', 'title:fox', '(', ')', '""', "'", 'a"b', '', '   ', '^fox', 'fox -', '\\']) {
      expect(() => searchNotes(db, q)).not.toThrow();
    }
    expect(searchNotes(db, '"fox"')).toHaveLength(1);
  });

  test('searchNotes handles Bangla', () => {
    const { db } = h;
    upsertNoteIndex(db, note({ title: 'রবীন্দ্রনাথ', text: 'আমার সোনার বাংলা আমি তোমায় ভালোবাসি' }));
    expect(searchNotes(db, 'সোনার')).toHaveLength(1);
    expect(searchNotes(db, 'ভালোবাসি')).toHaveLength(1);
    expect(searchNotes(db, 'রবীন্দ্রনাথ')).toHaveLength(1);
    expect(searchNotes(db, 'বাংলা*')).toHaveLength(1);
  });

  test('listNotes filters by type and paginates newest first', () => {
    const { db } = h;
    upsertNoteIndex(db, note({ path: 'notes/a.md', slug: 'notes/a', mtime: 1 }));
    upsertNoteIndex(db, note({ path: 'posts/b.md', slug: 'posts/b', type: 'post', mtime: 3, visibility: 'users' }));
    upsertNoteIndex(db, note({ path: 'posts/c.md', slug: 'posts/c', type: 'post', mtime: 2 }));
    expect(listNotes(db, { type: 'post' }).map((n) => n.path)).toEqual(['posts/b.md', 'posts/c.md']);
    expect(listNotes(db, { limit: 1, offset: 1 }).map((n) => n.path)).toEqual(['posts/c.md']);
    expect(listNotes(db)[0]).toMatchObject({ visibility: 'users', ownerId: 'u1' });
  });

  test('backlinks and link target resolution', () => {
    const { db } = h;
    const a = upsertNoteIndex(db, note({ path: 'notes/a.md', slug: 'notes/a', title: 'Alpha', aliases: ['Al'], links: [{ target: 'Beta' }, { target: 'missing' }] }));
    const b = upsertNoteIndex(db, note({ path: 'notes/b.md', slug: 'notes/b', title: 'Beta', links: [{ target: 'al' }, { target: 'notes/a' }] }));
    expect(resolveNoteLinkTargets(db)).toBe(3);
    expect(resolveNoteLinkTargets(db)).toBe(0);
    expect(getBacklinks(db, b).map((n) => n.id)).toEqual([a]);
    expect(getBacklinks(db, a).map((n) => n.id)).toEqual([b]);
    // deleting the target sets target_id null
    deleteNoteByPath(db, 'notes/b.md');
    expect(db.select().from(schema.noteLinks).all().every((l) => l.targetId === null)).toBe(true);
  });
});

describe('library', () => {
  test('listWorks, getWorkByCitekey, getPerson, getEdition', () => {
    seedLibrary();
    const { db } = h;
    const list = listWorks(db);
    expect(list.map((w) => w.citekey)).toEqual(['zzz1999', 'kahneman2011']);
    const k = list.find((w) => w.id === 'w1');
    expect(k?.editionCount).toBe(2);
    expect(k?.authors).toEqual([{ id: 'p1', name: 'Daniel Kahneman' }]);
    expect(k?.people.map((p) => p.role)).toEqual(['author', 'translator']);
    expect(list.find((w) => w.id === 'w2')?.editionCount).toBe(0);
    expect(getWorkByCitekey(db, 'kahneman2011')?.id).toBe('w1');
    expect(getWorkByCitekey(db, 'nope')).toBeUndefined();
    const p = getPerson(db, 'p2');
    expect(p?.works.translator.map((w) => w.id)).toEqual(['w1']);
    expect(p?.works.author).toEqual([]);
    expect(getPerson(db, 'nope')).toBeUndefined();
    expect(getEdition(db, 'e1')).toMatchObject({ visibility: 'family', isDefault: true, sharedWith: [] });
  });

  test('pages: replace, range, FTS, edition visibility fields', () => {
    seedLibrary();
    const { db } = h;
    replaceEditionPages(db, 'e1', ['page zero text', 'System one thinks fast', 'System two thinks slowly\n\nSecond paragraph', 'গল্প এবং কবিতা']);
    expect(getEdition(db, 'e1')?.pageCount).toBe(4);
    expect(getEditionPages(db, 'e1').length).toBe(4);
    expect(getEditionPages(db, 'e1', 1, 2).map((p) => p.pageIndex)).toEqual([1, 2]);
    expect(getEditionPages(db, 'e1', 3).map((p) => p.pageIndex)).toEqual([3]);
    const hits = searchPages(db, 'thinks');
    expect(hits.map((x) => x.pageIndex).sort()).toEqual([1, 2]);
    expect(hits[0]).toMatchObject({ editionId: 'e1', citekey: 'kahneman2011', visibility: 'family', ownerId: 'u1', sharedWith: [] });
    expect(hits[0]?.snippet).toContain(SNIPPET_START);
    expect(searchPages(db, 'কবিতা')).toHaveLength(1);
    // replacing removes old FTS rows
    replaceEditionPages(db, 'e1', ['only this']);
    expect(searchPages(db, 'thinks')).toEqual([]);
    expect(searchPages(db, 'only')).toHaveLength(1);
    for (const q of ['"', '-x', 'AND', 'a*', '']) expect(() => searchPages(db, q)).not.toThrow();
  });

  test('anchors, citations and citing notes', () => {
    seedLibrary();
    const { db } = h;
    const a = insertAnchor(db, { editionId: 'e1', pageIndex: 2, start: 5, end: 20, exact: 'thinks slowly', createdBy: 'u1', paragraph: 1, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }] });
    expect(a.id).toMatch(/^[a-z0-9]{6}$/);
    const b = insertAnchor(db, { id: 'abc123', editionId: 'e2', pageIndex: 0, start: 0, end: 3, exact: 'x', createdBy: 'u1' });
    expect(() => insertAnchor(db, { id: 'abc123', editionId: 'e2', pageIndex: 0, start: 0, end: 3, exact: 'x', createdBy: 'u1' })).toThrow();
    expect(getAnchor(db, a.id)?.rects).toEqual([{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }]);
    expect(listAnchorsForEdition(db, 'e1').map((x) => x.id)).toEqual([a.id]);
    expect(listAnchorsForWork(db, 'w1').map((x) => x.id).sort()).toEqual([a.id, b.id].sort());

    const n1 = upsertNoteIndex(db, note({ path: 'notes/one.md', slug: 'notes/one', title: 'One', citations: [{ citekey: 'kahneman2011', workId: 'w1', anchorId: a.id, raw: '[@kahneman2011#x]' }] }));
    // second note cites only by citekey (work imported later)
    const n2 = upsertNoteIndex(db, note({ path: 'notes/two.md', slug: 'notes/two', title: 'Two', citations: [{ citekey: 'kahneman2011', locator: { label: 'p', value: '3' } }, { citekey: 'kahneman2011' }] }));
    upsertNoteIndex(db, note({ path: 'notes/three.md', slug: 'notes/three', title: 'Three', citations: [{ citekey: 'zzz1999' }] }));
    expect(listCitationsForWork(db, 'w1')).toHaveLength(3);
    expect(listCitationsForWork(db, 'w1')[0]?.note).toMatchObject({ visibility: 'private', ownerId: 'u1' });
    expect(listCitationsForAnchor(db, a.id).map((c) => c.note.id)).toEqual([n1]);
    expect(listNotesCitingWork(db, 'w1').map((n) => n.id).sort()).toEqual([n1, n2].sort());
    expect(listNotesCitingPerson(db, 'p1').map((n) => n.id).sort()).toEqual([n1, n2].sort());
    expect(listNotesCitingPerson(db, 'p2')).toHaveLength(2);
  });

  test('reading positions upsert', () => {
    seedLibrary();
    const { db } = h;
    expect(getReadingPosition(db, 'u1', 'e1')).toBeUndefined();
    upsertReadingPosition(db, { userId: 'u1', editionId: 'e1', pageIndex: 3, scroll: 0.25, updatedAt: 5 });
    upsertReadingPosition(db, { userId: 'u1', editionId: 'e1', pageIndex: 9, scroll: 0.5, updatedAt: 6 });
    expect(getReadingPosition(db, 'u1', 'e1')).toEqual({ userId: 'u1', editionId: 'e1', pageIndex: 9, scroll: 0.5, updatedAt: 6 });
    expect(getReadingPosition(db, 'u2', 'e1')).toBeUndefined();
  });
});
