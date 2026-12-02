import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner, createUserWithPassword } from '@hoard/auth';
import { renderNote } from '@hoard/markdown';
import { getNoteBySlug, insertAnchor, newId, replaceEditionPages, schema } from '@hoard/db';
import {
  createRenderContext,
  createVaultFileResolver,
  indexVault,
  loadViewerById,
  openWorkerContext,
  type WorkerContext,
} from '../src/index.ts';

let dataDir: string;
let ctx: WorkerContext;
let ownerId: string;
let miaId: string; // member, family
let editionId: string;
let otherEditionId: string;

const QUOTE = 'the secret passage of the private book';

function note(rel: string, fm: Record<string, string>, body: string) {
  const full = join(ctx.paths.vault, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  const head = Object.entries(fm)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  writeFileSync(full, `---\n${head}\n---\n\n${body}\n`);
}

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'hoard-scope-'));
  ctx = openWorkerContext({ HOARD_DATA_DIR: dataDir });
  mkdirSync(ctx.paths.vault, { recursive: true });
  ownerId = await createOwner(ctx.auth, ctx.db, { email: 'owner@t.local', password: 'password123', name: 'Owner' });
  miaId = await createUserWithPassword(ctx.auth, ctx.db, {
    email: 'mia@t.local',
    password: 'password123',
    name: 'Mia',
    role: 'member',
    groups: ['family'],
  });

  const mkWork = (citekey: string, title: string, visibility: 'private' | 'family') => {
    const workId = newId();
    const edId = newId();
    ctx.db.insert(schema.works).values({ id: workId, citekey, title, year: 2001, createdAt: 1 }).run();
    ctx.db
      .insert(schema.editions)
      .values({
        id: edId,
        workId,
        filePath: `books/${citekey}.pdf`,
        pageCount: 1,
        ownerId,
        visibility,
        sharedWith: [],
        isDefault: true,
        createdAt: 1,
      })
      .run();
    replaceEditionPages(ctx.db, edId, [`Intro. ${QUOTE} ends here.`]);
    return { workId, edId };
  };

  const secret = mkWork('secretbook', 'Secret Title', 'private');
  const other = mkWork('openbook', 'Open Title', 'family');
  editionId = secret.edId;
  otherEditionId = other.edId;
  insertAnchor(ctx.db, {
    id: 'sec123',
    editionId,
    pageIndex: 0,
    pageLabel: '1',
    start: 7,
    end: 7 + QUOTE.length,
    exact: QUOTE,
    prefix: 'Intro. ',
    suffix: ' ends here.',
    paragraph: 1,
    rects: [],
    status: 'ok',
    createdBy: ownerId,
  });
});

afterEach(() => {
  ctx.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('citations are scoped to what the note author can view', () => {
  test('owner-authored note keeps quote and title for its family audience', async () => {
    note('notes/owner-cites.md', { visibility: 'family' }, '# Owner cites\n\nSee [@secretbook#sec123].');
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    const html = getNoteBySlug(ctx.db, 'notes/owner-cites')!.html;
    expect(html).toContain(`data-quote="${QUOTE}"`);
    expect(html).toContain('title="Secret Title"');
    expect(html).not.toContain('cite-missing');
  });

  test("a member's note citing a private edition renders as missing, with no quote, title or reader link", async () => {
    note(
      'notes/mia-cites.md',
      { visibility: 'users', owner: 'mia@t.local' },
      '# Mia cites\n\nSee [@secretbook#sec123], [@secretbook, p. 1] and [@secretbook].',
    );
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    const row = getNoteBySlug(ctx.db, 'notes/mia-cites')!;
    expect(row.ownerId).toBe(miaId);
    expect(row.html).not.toContain(QUOTE);
    expect(row.html).not.toContain('Secret Title');
    expect(row.html).not.toContain('/read/');
    expect(row.html.match(/class="cite cite-missing"/g)?.length).toBe(3);
    expect(row.html).toContain('>secretbook</a>');
  });

  test('an anchor that belongs to a different work is missing', async () => {
    // sec123 lives in the secretbook edition; citing it through openbook must not render it
    note('notes/wrong-work.md', { visibility: 'family' }, '# Wrong\n\n[@openbook#sec123]');
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    const row = getNoteBySlug(ctx.db, 'notes/wrong-work')!;
    expect(row.html).toContain('cite-missing');
    expect(row.html).not.toContain(QUOTE);
    const cite = ctx.db.select().from(schema.citations).all().find((c) => c.noteId === row.id)!;
    expect(cite.anchorId).toBeNull();
    expect(cite.editionId).toBe(otherEditionId);
  });

  test('createRenderContext takes the author and audience explicitly', async () => {
    const mia = loadViewerById(ctx.db, miaId);
    const owner = loadViewerById(ctx.db, ownerId);
    const src = 'x [@secretbook#sec123]';
    const asMia = await renderNote(src, createRenderContext(ctx.db, { author: mia, audience: { ownerId: miaId, visibility: 'users' } }));
    expect(asMia.html).toContain('cite-missing');
    const asOwner = await renderNote(src, createRenderContext(ctx.db, { author: owner, audience: { ownerId, visibility: 'users' } }));
    expect(asOwner.html).toContain(QUOTE);
  });
});

describe('wikilinks are scoped to the note audience and author', () => {
  test('a link resolves only if every viewer in the audience (and the author) can see the target', async () => {
    note('notes/private-target.md', { title: 'Private Target' }, '# Private Target');
    note('notes/family-target.md', { title: 'Family Target', visibility: 'family' }, '# Family Target');
    note('notes/users-target.md', { title: 'Users Target', visibility: 'users' }, '# Users Target');
    const links = '[[Private Target]] [[Family Target]] [[Users Target]]';
    note('notes/src-private.md', {}, `# a\n\n${links}`);
    note('notes/src-family.md', { visibility: 'family' }, `# b\n\n${links}`);
    note('notes/src-users.md', { visibility: 'users' }, `# c\n\n${links}`);
    // Mia's own family note: the audience can see Family Target, but Mia (the author) cannot see the owner's
    // private note, and a family-only note is fine for her.
    note('notes/src-mia.md', { visibility: 'family', owner: 'mia@t.local' }, `# d\n\n${links}`);
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });

    const html = (slug: string) => getNoteBySlug(ctx.db, slug)!.html;
    const exists = (h: string, text: string) => new RegExp(`data-exists="true"[^>]*>${text}</a>`).test(h);
    const missingPlain = (h: string, text: string) => new RegExp(`data-exists="false">${text}</a>`).test(h);

    const priv = html('notes/src-private');
    expect(exists(priv, 'Private Target') && exists(priv, 'Family Target') && exists(priv, 'Users Target')).toBe(true);

    const fam = html('notes/src-family');
    expect(missingPlain(fam, 'Private Target')).toBe(true);
    expect(exists(fam, 'Family Target')).toBe(true);
    expect(exists(fam, 'Users Target')).toBe(true);

    const users = html('notes/src-users');
    expect(missingPlain(users, 'Private Target')).toBe(true);
    expect(missingPlain(users, 'Family Target')).toBe(true);
    expect(exists(users, 'Users Target')).toBe(true);

    const mia = html('notes/src-mia');
    expect(missingPlain(mia, 'Private Target')).toBe(true);
    expect(exists(mia, 'Family Target')).toBe(true);

    // No title leaks into hidden links.
    expect(fam).not.toContain('title="Private Target"');
    expect(users).not.toContain('title="Family Target"');
  });
});

describe('embed resolution at index time', () => {
  test('resolved_path is the exact path, else a unique short-name match, else null', async () => {
    mkdirSync(join(ctx.paths.vault, 'assets'), { recursive: true });
    mkdirSync(join(ctx.paths.vault, 'journal'), { recursive: true });
    writeFileSync(join(ctx.paths.vault, 'assets', 'diagram.png'), 'x');
    writeFileSync(join(ctx.paths.vault, 'assets', 'dup.png'), 'x');
    writeFileSync(join(ctx.paths.vault, 'journal', 'dup.png'), 'x');
    writeFileSync(join(ctx.paths.vault, 'journal', 'private-scan.png'), 'x');
    note(
      'notes/embeds.md',
      { visibility: 'family' },
      '# e\n\n![[assets/diagram.png]] ![[diagram.png]] ![[dup.png]] ![[journal/private-scan.png]] ![[nope.png]] ![[private-scan]]',
    );
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    const id = getNoteBySlug(ctx.db, 'notes/embeds')!.id;
    const links = ctx.db.select().from(schema.noteLinks).all().filter((l) => l.sourceId === id);
    const resolved = Object.fromEntries(links.map((l) => [l.target, l.resolvedPath]));
    expect(resolved['assets/diagram.png']).toBe('assets/diagram.png');
    expect(resolved['diagram.png']).toBe('assets/diagram.png');
    expect(resolved['dup.png']).toBeNull(); // two candidates
    expect(resolved['journal/private-scan.png']).toBe('journal/private-scan.png');
    expect(resolved['nope.png']).toBeNull();
    expect(resolved['private-scan']).toBeNull(); // no extension: not a file embed
  });

  test('createVaultFileResolver ignores dot-directories, traversal and markdown', () => {
    mkdirSync(join(ctx.paths.vault, '.obsidian'), { recursive: true });
    writeFileSync(join(ctx.paths.vault, '.obsidian', 'x.png'), 'x');
    writeFileSync(join(ctx.paths.vault, 'note.md'), '# n');
    const r = createVaultFileResolver(ctx.paths.vault);
    expect(r.resolve('x.png')).toBeNull();
    expect(r.resolve('.obsidian/x.png')).toBeNull();
    expect(r.resolve('../x.png')).toBeNull();
    expect(r.resolve('note.md')).toBeNull();
  });
});

describe('indexVault with an unusable vault root', () => {
  test('throws and leaves every note row in place', async () => {
    note('notes/keep.md', { visibility: 'users' }, '# Keep');
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    expect(getNoteBySlug(ctx.db, 'notes/keep')).toBeDefined();

    await expect(indexVault({ db: ctx.db, vaultDir: join(dataDir, 'no-such-vault') })).rejects.toThrow(/Vault directory/);
    // a file instead of a directory is just as unusable
    writeFileSync(join(dataDir, 'not-a-dir'), 'x');
    await expect(indexVault({ db: ctx.db, vaultDir: join(dataDir, 'not-a-dir') })).rejects.toThrow();
    expect(getNoteBySlug(ctx.db, 'notes/keep')).toBeDefined();
  });
});

