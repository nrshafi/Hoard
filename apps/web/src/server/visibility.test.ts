import { describe, expect, test } from 'bun:test';
import type { Viewer, Visibility } from '@hoard/core';
import { createMemoryDb, schema, type HoardDb } from '@hoard/db';
import { renderNote } from '@hoard/markdown';
import { loadPersonPage, loadWorkPage } from './library-core';
import { previewRenderContext } from './notes-core';
import { visibleWorkIdsFor } from './work-visibility';

const owner: Viewer = { id: 'owner1', role: 'owner', groups: [], name: 'Owner' };
const mia: Viewer = { id: 'mia1', role: 'member', groups: ['family'], name: 'Mia' }; // family member
const bob: Viewer = { id: 'bob1', role: 'member', groups: [], name: 'Bob' }; // no groups

function seed() {
  const { db } = createMemoryDb();
  for (const [v, role] of [
    [owner, 'owner'],
    [mia, 'member'],
    [bob, 'member'],
  ] as const) {
    db.insert(schema.user)
      .values({ id: v.id, name: v.name, email: `${v.id}@t.local`, role, groups: JSON.stringify(v.groups) })
      .run();
  }
  db.insert(schema.people).values({ id: 'p1', name: 'Ada Author', nameVariants: [], createdAt: 1 }).run();
  const work = (id: string, citekey: string, editionVisibility: Visibility | null) => {
    db.insert(schema.works).values({ id, citekey, title: `Title of ${citekey}`, createdAt: 1 }).run();
    db.insert(schema.workPeople).values({ workId: id, personId: 'p1', role: 'author', position: 0 }).run();
    if (editionVisibility) {
      db.insert(schema.editions)
        .values({
          id: `e-${id}`,
          workId: id,
          filePath: `books/${id}.pdf`,
          ownerId: owner.id,
          visibility: editionVisibility,
          createdAt: 1,
        })
        .run();
    }
  };
  work('w-private', 'privatebook', 'private');
  work('w-family', 'familybook', 'family');
  work('w-nofile', 'nofilebook', null);

  const note = (id: string, ownerId: string, visibility: Visibility) =>
    db
      .insert(schema.notes)
      .values({ id, path: `notes/${id}.md`, slug: `notes/${id}`, title: id, visibility, ownerId, hash: 'h', mtime: 1, indexedAt: 1 })
      .run();
  const cite = (noteId: string, citekey: string, workId: string) =>
    db.insert(schema.citations).values({ id: `${noteId}-${citekey}`, noteId, citekey, workId, raw: `[@${citekey}]` }).run();

  // Bob's private note citing a private book, and Bob's users-visible note citing it too.
  note('bob-private', bob.id, 'private');
  cite('bob-private', 'privatebook', 'w-private');
  note('bob-public', bob.id, 'users');
  cite('bob-public', 'privatebook', 'w-private');
  // Owner's family note citing the private book and a book that has no edition file.
  note('owner-family', owner.id, 'family');
  cite('owner-family', 'privatebook', 'w-private');
  cite('owner-family', 'nofilebook', 'w-nofile');
  return db;
}

describe('work visibility', () => {
  test('citing a private work in your own note does not reveal it', () => {
    const db = seed();
    // Bob cannot open any edition of w-private; his notes citing it add nothing, not even for himself.
    expect(visibleWorkIdsFor(db, bob).has('w-private')).toBe(false);
    expect(loadWorkPage(db, bob, 'privatebook')).toBeNull();
    // Mia can view bob-public (users) but its author cannot open the book either.
    expect(visibleWorkIdsFor(db, mia).has('w-private')).toBe(true); // via the owner's family note, not Bob's
  });

  test('a viewable note authored by someone who can open an edition makes the work visible', () => {
    const db = seed();
    const miaWorks = visibleWorkIdsFor(db, mia);
    expect(miaWorks.has('w-family')).toBe(true); // can view the edition itself
    expect(miaWorks.has('w-private')).toBe(true); // owner-authored family note cites it
    expect(miaWorks.has('w-nofile')).toBe(true); // owner-authored; the owner can view everything
    // Bob cannot see the owner's family note, so he gets nothing from it.
    const bobWorks = visibleWorkIdsFor(db, bob);
    expect(bobWorks.has('w-private')).toBe(false);
    expect(bobWorks.has('w-nofile')).toBe(false);
    expect(bobWorks.has('w-family')).toBe(false);
    expect(visibleWorkIdsFor(db, owner).size).toBe(3);
  });

  test('work page: 404 (null) when only a non-qualifying note cites it', () => {
    const db = seed();
    expect(loadWorkPage(db, bob, 'privatebook')).toBeNull();
    expect(loadWorkPage(db, bob, 'familybook')).toBeNull();
    const page = loadWorkPage(db, mia, 'privatebook')!;
    expect(page.work.title).toBe('Title of privatebook');
    expect(page.editions).toEqual([]); // she still cannot open the file
    expect(page.citingNotes.map((n) => n.slug)).toEqual(expect.arrayContaining(['notes/owner-family', 'notes/bob-public']));
    expect(loadWorkPage(db, owner, 'privatebook')).not.toBeNull();
  });

  test('person page lists only visible works; a person with none is a 404 for non-owners', () => {
    const db = seed();
    const forBob = loadPersonPage(db, bob, 'p1');
    expect(forBob).toBeNull(); // every one of the person's works is invisible to Bob, even though he cites one

    const forMia = loadPersonPage(db, mia, 'p1')!;
    expect(forMia.works.flatMap((g) => g.works.map((w) => w.citekey)).sort()).toEqual(['familybook', 'nofilebook', 'privatebook']);

    // Make everything invisible to Mia: drop the owner's family note and her family edition access.
    db.delete(schema.notes).run();
    db.update(schema.editions).set({ visibility: 'private' }).run();
    expect(loadPersonPage(db, mia, 'p1')).toBeNull();
    const forOwner = loadPersonPage(db, owner, 'p1')!;
    expect(forOwner.works[0]!.works.length).toBe(3);
  });
});

describe('editor preview render context', () => {
  function previewDb(): HoardDb {
    const db = seed();
    const note = (id: string, title: string, ownerId: string, visibility: Visibility) =>
      db
        .insert(schema.notes)
        .values({ id, path: `notes/${id}.md`, slug: `notes/${id}`, title, visibility, ownerId, hash: 'h', mtime: 1, indexedAt: 1 })
        .run();
    note('t-owner-private', 'Owners Private Target', owner.id, 'private');
    note('t-owner-family', 'Owners Family Target', owner.id, 'family');
    note('t-bob-private', 'Bobs Private Target', bob.id, 'private');
    return db;
  }
  const render = async (db: HoardDb, viewer: Viewer, source: string) =>
    (await renderNote(source, previewRenderContext(db, viewer, source, '/nonexistent-vault'))).html;

  test('links to notes the previewing user cannot view stay unresolved', async () => {
    const db = previewDb();
    const html = await render(db, bob, '[[Owners Private Target]] [[Owners Family Target]] [[Bobs Private Target]]');
    expect(html).toContain('data-exists="false">Owners Private Target</a>');
    expect(html).toContain('data-exists="false">Owners Family Target</a>');
    expect(html).toContain('data-exists="true" title="Bobs Private Target">Bobs Private Target</a>'); // his own, default private
    expect(html).not.toContain('title="Owners');
  });

  test('the audience comes from the frontmatter visibility the editor currently has', async () => {
    const db = previewDb();
    // Bob's own private note is not visible to a family audience (in the stored note it would be a missing link).
    const family = await render(db, bob, '---\nvisibility: family\n---\n[[Bobs Private Target]]');
    expect(family).toContain('data-exists="false">Bobs Private Target</a>');
    const priv = await render(db, bob, '---\nvisibility: private\n---\n[[Bobs Private Target]]');
    expect(priv).toContain('data-exists="true"');
  });

  test('citations in the preview follow the previewing author', async () => {
    const db = previewDb();
    const asBob = await render(db, bob, '[@privatebook]');
    expect(asBob).toContain('cite-missing');
    expect(asBob).not.toContain('Title of privatebook');
    const asOwner = await render(db, owner, '[@privatebook]');
    expect(asOwner).toContain('title="Title of privatebook"');
  });
});

describe('note hrefs', () => {
  test('work page note links encode each slug segment', () => {
    const db = seed();
    db.insert(schema.notes)
      .values({ id: 'odd', path: 'notes/a b/c#d.md', slug: 'notes/a b/c#d', title: 'Odd', visibility: 'users', ownerId: owner.id, hash: 'h', mtime: 1, indexedAt: 1 })
      .run();
    db.insert(schema.citations).values({ id: 'odd-c', noteId: 'odd', citekey: 'familybook', workId: 'w-family', raw: 'x' }).run();
    const page = loadWorkPage(db, mia, 'familybook')!;
    expect(page.citingNotes.find((n) => n.id === 'odd')!.href).toBe('/n/notes/a%20b/c%23d');
  });
});
