import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Viewer } from '@hoard/core';
import { createMemoryDb, getAnchor, insertAnchor, replaceEditionPages, schema } from '@hoard/db';
import { StaleWriteError, formatConflictPath, sha256Hex, withPathLock, writeConflictCopy, writeFileAtomic } from './notes-core';
import { listReaderMarkers, setAnchorStatusForViewer } from './reader-core';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hoard-save-'));
  mkdirSync(join(dir, 'notes'), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('conflict copies', () => {
  const when = new Date(2026, 11, 3, 9, 5, 42);

  test('two conflicts in the same second get distinct files; none is overwritten', async () => {
    const a = await writeConflictCopy(dir, 'notes/a.md', 'first', when);
    const b = await writeConflictCopy(dir, 'notes/a.md', 'second', when);
    const c = await writeConflictCopy(dir, 'notes/a.md', 'third', when);
    expect(a).toBe('notes/a.conflict-20261203-090542.md');
    expect(b).toBe('notes/a.conflict-20261203-090542-2.md');
    expect(c).toBe('notes/a.conflict-20261203-090542-3.md');
    expect([a, b, c].map((p) => readFileSync(join(dir, p), 'utf8'))).toEqual(['first', 'second', 'third']);
    // still recognisable as a conflict copy by the indexer (*.conflict-*.md)
    expect(/\.conflict-[^/]+\.md$/.test(b)).toBe(true);
  });

  test('an existing file with the base name is never replaced', async () => {
    writeFileSync(join(dir, formatConflictPath('notes/a.md', when)), 'precious');
    const p = await writeConflictCopy(dir, 'notes/a.md', 'new', when);
    expect(p).not.toBe(formatConflictPath('notes/a.md', when));
    expect(readFileSync(join(dir, formatConflictPath('notes/a.md', when)), 'utf8')).toBe('precious');
  });

  test('concurrent writers in the same second all keep their content', async () => {
    const paths = await Promise.all(['x', 'y', 'z', 'w'].map((t) => writeConflictCopy(dir, 'notes/a.md', t, when)));
    expect(new Set(paths).size).toBe(4);
    expect(paths.map((p) => readFileSync(join(dir, p), 'utf8')).sort()).toEqual(['w', 'x', 'y', 'z']);
  });
});

describe('save serialisation and the pre-rename hash check', () => {
  test('withPathLock runs same-key work one at a time, in order, and survives a failure', async () => {
    const log: string[] = [];
    const task = (name: string, ms: number, fail = false) =>
      withPathLock('notes/a.md', async () => {
        log.push(`start ${name}`);
        await Bun.sleep(ms);
        log.push(`end ${name}`);
        if (fail) throw new Error(name);
      });
    const results = await Promise.allSettled([task('1', 30, true), task('2', 5), task('3', 1)]);
    expect(log).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  });

  test('different keys do not wait for each other', async () => {
    const log: string[] = [];
    await Promise.all([
      withPathLock('a', async () => {
        await Bun.sleep(30);
        log.push('a');
      }),
      withPathLock('b', async () => {
        log.push('b');
      }),
    ]);
    expect(log).toEqual(['b', 'a']);
  });

  test('writeFileAtomic refuses to replace a file that changed after it was hashed', async () => {
    const file = join(dir, 'notes', 'a.md');
    writeFileSync(file, 'v1');
    const baseHash = sha256Hex('v1');
    writeFileSync(file, 'edited elsewhere'); // an external writer got in between

    await expect(writeFileAtomic(file, 'mine', { expectedHash: baseHash })).rejects.toBeInstanceOf(StaleWriteError);
    expect(readFileSync(file, 'utf8')).toBe('edited elsewhere');
    expect(readdirSync(join(dir, 'notes')).filter((n) => n.startsWith('.hoard-tmp'))).toEqual([]);

    await writeFileAtomic(file, 'mine', { expectedHash: sha256Hex('edited elsewhere') });
    expect(readFileSync(file, 'utf8')).toBe('mine');
  });

  test('a new file must not appear while saving (expectedHash null)', async () => {
    const file = join(dir, 'notes', 'new.md');
    writeFileSync(file, 'appeared');
    await expect(writeFileAtomic(file, 'mine', { expectedHash: null })).rejects.toBeInstanceOf(StaleWriteError);
    expect(readFileSync(file, 'utf8')).toBe('appeared');
    rmSync(file);
    await writeFileAtomic(file, 'mine', { expectedHash: null });
    expect(existsSync(file)).toBe(true);
  });

  test('two racing saves from the same base: one wins, the other is detected as stale', async () => {
    const file = join(dir, 'notes', 'race.md');
    writeFileSync(file, 'base');
    const baseHash = sha256Hex('base');
    // Same shape as saveNote: under the lock, hash the disk, compare with baseHash, then write with the guard.
    const save = (content: string) =>
      withPathLock('notes/race.md', async () => {
        const disk = readFileSync(file);
        if (sha256Hex(disk) !== baseHash) return 'conflict';
        await Bun.sleep(5);
        await writeFileAtomic(file, content, { expectedHash: sha256Hex(disk) });
        return 'saved';
      });
    const results = await Promise.all([save('A'), save('B')]);
    expect(results).toEqual(['saved', 'conflict']);
    expect(readFileSync(file, 'utf8')).toBe('A');
  });
});

describe('orphaned anchors in the reader', () => {
  const owner: Viewer = { id: 'owner1', role: 'owner', groups: [], name: 'Owner' };
  const family: Viewer = { id: 'fam1', role: 'member', groups: ['family'], name: 'Fam' };

  function seed() {
    const { db } = createMemoryDb();
    db.insert(schema.works).values({ id: 'w1', citekey: 'k2020', title: 'K', createdAt: 1 }).run();
    db.insert(schema.editions)
      .values({ id: 'e1', workId: 'w1', filePath: 'b/k.pdf', ownerId: owner.id, visibility: 'family', createdAt: 1 })
      .run();
    replaceEditionPages(db, 'e1', ['Alpha beta gamma delta.']);
    for (const [id, status] of [['okay01', 'ok'], ['lost01', 'orphaned']] as const) {
      insertAnchor(db, {
        id,
        editionId: 'e1',
        pageIndex: 0,
        pageLabel: '1',
        start: 0,
        end: 5,
        exact: 'Alpha',
        prefix: '',
        suffix: '',
        paragraph: 1,
        rects: [],
        status,
        createdBy: owner.id,
      });
    }
    return db;
  }

  test('the flag is two-way: the owner can set an anchor back to ok', () => {
    const db = seed();
    expect(setAnchorStatusForViewer(db, owner, 'lost01', 'ok')).toBe(true);
    expect(getAnchor(db, 'lost01')!.status).toBe('ok');
    expect(setAnchorStatusForViewer(db, owner, 'lost01', 'orphaned')).toBe(true);
    expect(getAnchor(db, 'lost01')!.status).toBe('orphaned');
  });

  test('members cannot change the status either way', () => {
    const db = seed();
    expect(setAnchorStatusForViewer(db, family, 'lost01', 'ok')).toBe(false);
    expect(setAnchorStatusForViewer(db, family, 'okay01', 'orphaned')).toBe(false);
    expect(getAnchor(db, 'lost01')!.status).toBe('orphaned');
    expect(getAnchor(db, 'okay01')!.status).toBe('ok');
  });

  test('the owner still gets orphaned markers, flagged; members only get healthy ones', () => {
    const db = seed();
    const forOwner = listReaderMarkers(db, owner, 'e1');
    expect(forOwner.map((a) => [a.id, a.orphaned]).sort()).toEqual([
      ['lost01', true],
      ['okay01', false],
    ]);
    expect(listReaderMarkers(db, family, 'e1').map((a) => [a.id, a.orphaned])).toEqual([['okay01', false]]);
  });

  test('marker links to citing notes encode each slug segment', () => {
    const db = seed();
    db.insert(schema.notes)
      .values({ id: 'n1', path: 'notes/a b/c#d.md', slug: 'notes/a b/c#d', title: 'T', visibility: 'family', ownerId: owner.id, hash: 'h', mtime: 1, indexedAt: 1 })
      .run();
    db.insert(schema.citations).values({ id: 'c1', noteId: 'n1', citekey: 'k2020', workId: 'w1', editionId: 'e1', anchorId: 'okay01', raw: 'x' }).run();
    const marker = listReaderMarkers(db, family, 'e1').find((a) => a.id === 'okay01')!;
    expect(marker.citedBy[0]!.href).toBe('/n/notes/a%20b/c%23d');
  });
});
