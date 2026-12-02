import { describe, expect, test } from 'bun:test';
import type { Viewer } from '@hoard/core';
import { createMemoryDb, getAnchor, replaceEditionPages, schema } from '@hoard/db';
import { canViewVaultFile, isServableVaultPath, parseRange } from './files';
import { AnchorError, createAnchorForViewer, markAnchorOrphanedForViewer, savePositionForViewer } from './reader-core';

const owner: Viewer = { id: 'owner1', role: 'owner', groups: [], name: 'Owner' };
const family: Viewer = { id: 'fam1', role: 'member', groups: ['family'], name: 'Fam' };
const stranger: Viewer = { id: 'str1', role: 'member', groups: [], name: 'Stranger' };

describe('parseRange', () => {
  test('no header and unknown units give the full body', () => {
    expect(parseRange(null, 100)).toEqual({ kind: 'none' });
    expect(parseRange('items=0-1', 100)).toEqual({ kind: 'none' });
    expect(parseRange('bytes=0-1,5-6', 100)).toEqual({ kind: 'none' });
  });
  test('closed, open and suffix ranges', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ kind: 'range', start: 0, end: 99 });
    expect(parseRange('bytes=900-', 1000)).toEqual({ kind: 'range', start: 900, end: 999 });
    expect(parseRange('bytes=-50', 1000)).toEqual({ kind: 'range', start: 950, end: 999 });
    expect(parseRange('bytes=990-5000', 1000)).toEqual({ kind: 'range', start: 990, end: 999 });
  });
  test('unsatisfiable or malformed ranges', () => {
    expect(parseRange('bytes=1000-', 1000).kind).toBe('unsatisfiable');
    expect(parseRange('bytes=5-2', 1000).kind).toBe('unsatisfiable');
    expect(parseRange('bytes=-', 1000).kind).toBe('unsatisfiable');
    expect(parseRange('bytes=abc-def', 1000).kind).toBe('unsatisfiable');
    expect(parseRange('bytes=0-0', 0).kind).toBe('unsatisfiable');
  });
});

function seedLibrary() {
  const { db } = createMemoryDb();
  db.insert(schema.works).values({ id: 'w1', citekey: 'smith2020', title: 'Smith', createdAt: 1 }).run();
  db.insert(schema.editions)
    .values({
      id: 'e1',
      workId: 'w1',
      filePath: 'books/s/s.pdf',
      ownerId: owner.id,
      visibility: 'family',
      pageLabels: ['i', 'ii'],
      createdAt: 1,
    })
    .run();
  replaceEditionPages(db, 'e1', ['Intro text here.', 'First para of page two.\n\nSecond para: the quick brown fox.']);
  return db;
}

describe('createAnchorForViewer', () => {
  const quote = (exact: string) => ({ exact, prefix: '', suffix: '' });

  test('stores a verified anchor and returns [@citekey#id]', () => {
    const db = seedLibrary();
    const text = 'First para of page two.\n\nSecond para: the quick brown fox.';
    const start = text.indexOf('quick brown');
    const r = createAnchorForViewer(db, family, {
      editionId: 'e1',
      pageIndex: 1,
      start,
      end: start + 11,
      quote: quote('quick brown'),
      rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
      paragraph: 99,
    });
    expect(r.citeKey).toMatch(/^\[@smith2020#[a-z0-9]{6}\]$/);
    const row = getAnchor(db, r.id)!;
    expect(row.exact).toBe('quick brown');
    expect(row.pageLabel).toBe('ii');
    expect(row.paragraph).toBe(2); // recomputed server side, client's 99 ignored
    expect(row.prefix.endsWith('Second para: the ')).toBe(true);
    expect(row.createdBy).toBe(family.id);
  });

  test('corrects wrong offsets when the quote occurs on the page, rejects otherwise', () => {
    const db = seedLibrary();
    const ok = createAnchorForViewer(db, owner, {
      editionId: 'e1', pageIndex: 0, start: 0, end: 5, quote: quote('text'), rects: [],
    });
    expect(getAnchor(db, ok.id)!.start).toBe('Intro '.length);
    expect(() =>
      createAnchorForViewer(db, owner, { editionId: 'e1', pageIndex: 0, start: 0, end: 5, quote: quote('absent'), rects: [] }),
    ).toThrow(AnchorError);
  });

  test('rejects viewers who cannot view the edition, and unknown pages', () => {
    const db = seedLibrary();
    const input = { editionId: 'e1', pageIndex: 0, start: 0, end: 5, quote: quote('Intro'), rects: [] };
    expect(() => createAnchorForViewer(db, stranger, input)).toThrow('Edition not found');
    expect(() => createAnchorForViewer(db, owner, { ...input, pageIndex: 9 })).toThrow('Page not found');
  });
});

describe('reading position and orphan flag', () => {
  test('position saves only for viewable editions within page count', () => {
    const db = seedLibrary();
    expect(savePositionForViewer(db, family, { editionId: 'e1', pageIndex: 1, scroll: 0.3 })).toBe(true);
    expect(savePositionForViewer(db, family, { editionId: 'e1', pageIndex: 5, scroll: 0 })).toBe(false);
    expect(savePositionForViewer(db, stranger, { editionId: 'e1', pageIndex: 0, scroll: 0 })).toBe(false);
  });
  test('only the owner can flag orphans', () => {
    const db = seedLibrary();
    const { id } = createAnchorForViewer(db, owner, {
      editionId: 'e1', pageIndex: 0, start: 0, end: 5, quote: { exact: 'Intro', prefix: '', suffix: '' }, rects: [],
    });
    expect(markAnchorOrphanedForViewer(db, family, id)).toBe(false);
    expect(getAnchor(db, id)!.status).toBe('ok');
    expect(markAnchorOrphanedForViewer(db, owner, id)).toBe(true);
    expect(getAnchor(db, id)!.status).toBe('orphaned');
  });
});

describe('vault file access', () => {
  const mia: Viewer = { id: 'mia1', role: 'member', groups: ['family'], name: 'Mia' };

  function seedVault() {
    const { db } = createMemoryDb();
    const user = (id: string, role: 'owner' | 'member') =>
      db.insert(schema.user).values({ id, name: id, email: id + '@t.local', role }).run();
    user(owner.id, 'owner');
    user(mia.id, 'member');
    const note = (id: string, visibility: 'private' | 'family' | 'users', ownerId = owner.id) =>
      db.insert(schema.notes)
        .values({ id, path: 'notes/' + id + '.md', slug: 'notes/' + id, title: id, visibility, ownerId, hash: 'h', mtime: 1, indexedAt: 1 })
        .run();
    note('pub', 'family');
    note('priv', 'private');
    note('mia-note', 'users', mia.id);
    const embed = (sourceId: string, target: string, resolvedPath: string | null, isEmbed = true) =>
      db.insert(schema.noteLinks).values({ sourceId, target, embed: isEmbed, resolvedPath }).run();
    embed('pub', 'assets/shared.png', 'assets/shared.png');
    embed('priv', 'secret.png', 'journal/secret.png');
    embed('pub', 'assets/linked-only.png', 'assets/linked-only.png', false);
    embed('mia-note', 'journal/private-scan.png', 'journal/private-scan.png');
    embed('pub', 'unresolved.png', null);
    return db;
  }

  test('path hygiene', () => {
    expect(isServableVaultPath('assets/a.png')).toBe(true);
    for (const p of ['', '.git/config', 'a/../b', '/etc/passwd', 'a\\b', 'a//b', 'a\0b']) {
      expect(isServableVaultPath(p)).toBe(false);
    }
  });

  test('owner sees any non-hidden file', () => {
    const db = seedVault();
    expect(canViewVaultFile(db, owner, 'assets/anything.png')).toBe(true);
    expect(canViewVaultFile(db, owner, '.obsidian/app.json')).toBe(false);
  });

  test('members need an embed from a viewable note', () => {
    const db = seedVault();
    expect(canViewVaultFile(db, family, 'assets/shared.png')).toBe(true);
    expect(canViewVaultFile(db, stranger, 'assets/shared.png')).toBe(false); // note is family-only
    expect(canViewVaultFile(db, family, 'journal/secret.png')).toBe(false); // embedded only by a private note
    expect(canViewVaultFile(db, family, 'secret.png')).toBe(false);
    expect(canViewVaultFile(db, family, 'assets/linked-only.png')).toBe(false); // plain link, not an embed
    expect(canViewVaultFile(db, family, 'notes/pub.md')).toBe(false); // markdown never served to members
  });

  test('a member cannot publish a file by embedding it in their own note', () => {
    const db = seedVault();
    // mia's note is visible to everyone and embeds journal/private-scan.png, but she is not the archive owner
    expect(canViewVaultFile(db, stranger, 'journal/private-scan.png')).toBe(false);
    expect(canViewVaultFile(db, mia, 'journal/private-scan.png')).toBe(false);
    expect(canViewVaultFile(db, owner, 'journal/private-scan.png')).toBe(true);
  });

  test('the match is the resolved path, not a substring or suffix of the target', () => {
    const db = seedVault();
    expect(canViewVaultFile(db, family, 'other/assets/shared.png')).toBe(false);
    expect(canViewVaultFile(db, family, 'shared.png')).toBe(false);
    expect(canViewVaultFile(db, family, 'x/assets/shared.png.bak')).toBe(false);
    expect(canViewVaultFile(db, family, 'unresolved.png')).toBe(false); // embed that did not resolve at index time
    expect(canViewVaultFile(db, family, 'deep/dir/unresolved.png')).toBe(false);
  });
});
