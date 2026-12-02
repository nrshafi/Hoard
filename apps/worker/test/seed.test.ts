import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, getAnchor, getEditionPages, getNoteBySlug, getWorkByCitekey, schema, searchNotes, searchPages } from '@hoard/db';
import { openWorkerContext, seed, type WorkerContext } from '../src/index.ts';

let dataDir: string;
let ctx: WorkerContext;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'hoard-worker-seed-'));
  ctx = openWorkerContext({ HOARD_DATA_DIR: dataDir });
});

afterEach(() => {
  ctx.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function tableCounts(c: WorkerContext) {
  return {
    users: c.db.select().from(schema.user).all().length,
    notes: c.db.select().from(schema.notes).all().length,
    noteLinks: c.db.select().from(schema.noteLinks).all().length,
    people: c.db.select().from(schema.people).all().length,
    works: c.db.select().from(schema.works).all().length,
    workPeople: c.db.select().from(schema.workPeople).all().length,
    editions: c.db.select().from(schema.editions).all().length,
    editionPages: c.db.select().from(schema.editionPages).all().length,
    anchors: c.db.select().from(schema.anchors).all().length,
    citations: c.db.select().from(schema.citations).all().length,
  };
}

describe('seed', () => {
  test('seeds sample vault, 2 PDFs, anchors, and accounts idempotently', async () => {
    const first = await seed(ctx);
    const countsAfterFirst = tableCounts(ctx);

    expect(countsAfterFirst.users).toBe(2);
    expect(countsAfterFirst.notes).toBeGreaterThanOrEqual(8);
    expect(countsAfterFirst.works).toBe(2);
    expect(countsAfterFirst.editions).toBe(2);
    expect(countsAfterFirst.anchors).toBe(3);

    // Book 1 >= 30 pages with roman-numeral front matter i-iv
    const vanceBook = first.books.find((b) => b.citekey === 'vance-archive')!;
    expect(vanceBook.pageCount).toBeGreaterThanOrEqual(30);
    const vanceWork = getWorkByCitekey(ctx.db, 'vance-archive')!;
    const vanceEdition = ctx.db.select().from(schema.editions).all().find((e) => e.workId === vanceWork.id)!;
    expect(vanceEdition.pageLabels?.slice(0, 5)).toEqual(['i', 'ii', 'iii', 'iv', '1']);
    expect(vanceEdition.visibility).toBe('family');

    // Anchors match extracted page text
    for (const a of first.anchors) {
      const row = getAnchor(ctx.db, a.id)!;
      expect(row.status).toBe('ok');
      const pages = getEditionPages(ctx.db, row.editionId);
      const pageText = pages.find((p) => p.pageIndex === row.pageIndex)!.text;
      expect(pageText.slice(row.start, row.end)).toBe(row.exact);
    }

    // Vault contents: post, journal, Bangla note, image embed, missing link, citations
    const post = getNoteBySlug(ctx.db, 'posts/why-keep-a-personal-archive')!;
    expect(post.type).toBe('post');
    expect(post.visibility).toBe('family');
    expect(post.html).toContain('<img class="embed" src="/f/vault/assets/archive-diagram.png"');
    expect(existsSync(join(ctx.paths.vault, 'assets', 'archive-diagram.png'))).toBe(true);

    const journal = getNoteBySlug(ctx.db, 'journal/2026-12-01')!;
    expect(journal.type).toBe('journal');
    expect(journal.visibility).toBe('private');

    const bangla = getNoteBySlug(ctx.db, 'notes/rabindranath-tagore')!;
    expect(bangla.visibility).toBe('users');
    expect(searchNotes(ctx.db, 'শান্তিনিকেতন').length).toBeGreaterThan(0);
    expect(searchPages(ctx.db, 'scaffolding').length).toBeGreaterThan(0);

    // Re-running seed is idempotent
    const second = await seed(ctx);
    const countsAfterSecond = tableCounts(ctx);
    expect(countsAfterSecond).toEqual(countsAfterFirst);
    expect(second.owner.created).toBe(false);
    expect(second.family.created).toBe(false);
    expect(second.vault.filesWritten).toBe(0);
    expect(second.indexResult.indexed).toBe(0);
    expect(second.indexResult.skipped).toBe(countsAfterFirst.notes);
  });

  test('re-seeding never overwrites vault edits or resets edition visibility', async () => {
    await seed(ctx);
    const notePath = join(ctx.paths.vault, 'notes', 'rabindranath-tagore.md');
    const edited = '# My own rewrite. User edit that must survive.';
    writeFileSync(notePath, edited);
    const vance = getWorkByCitekey(ctx.db, 'vance-archive')!;
    ctx.db.update(schema.editions).set({ visibility: 'private' }).where(eq(schema.editions.workId, vance.id)).run();

    const second = await seed(ctx);
    expect(readFileSync(notePath, 'utf8')).toBe(edited);
    expect(second.vault.filesWritten).toBe(0);
    expect(ctx.db.select().from(schema.editions).where(eq(schema.editions.workId, vance.id)).get()!.visibility).toBe('private');

    // A deleted seed file is recreated, the rest stays as it is.
    rmSync(join(ctx.paths.vault, 'notes', 'rabindranath-tagore.md'));
    const third = await seed(ctx);
    expect(third.vault.filesWritten).toBe(1);
  });

  test('CLI create-owner and invite work with HOARD_DATA_DIR and HOARD_BASE_URL', async () => {
    const cliDir = mkdtempSync(join(tmpdir(), 'hoard-worker-cli-'));
    try {
      const env = {
        ...process.env,
        HOARD_DATA_DIR: cliDir,
        HOARD_BASE_URL: 'http://example.test:4000',
      };
      const createRes = Bun.spawnSync({
        cmd: [
          'bun',
          'apps/worker/src/cli.ts',
          'create-owner',
          '--email',
          'cli-owner@hoard.local',
          '--password',
          'strong-pass-123',
          '--name',
          'CLI Owner',
        ],
        env,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(createRes.exitCode).toBe(0);
      expect(new TextDecoder().decode(createRes.stdout)).toContain('cli-owner@hoard.local');

      const inviteRes = Bun.spawnSync({
        cmd: [
          'bun',
          'apps/worker/src/cli.ts',
          'invite',
          '--role',
          'member',
          '--groups',
          'family,friends',
        ],
        env,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(inviteRes.exitCode).toBe(0);
      const out = new TextDecoder().decode(inviteRes.stdout).trim();
      expect(out.startsWith('http://example.test:4000/invite/')).toBe(true);
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});
