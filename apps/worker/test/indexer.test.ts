import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner, createUserWithPassword } from '@hoard/auth';
import { createQuoteSelector, paragraphNumber } from '@hoard/core';
import {
  eq,
  getNoteBySlug,
  insertAnchor,
  newId,
  replaceEditionPages,
  schema,
  searchNotes,
} from '@hoard/db';
import { indexFile, indexVault, openWorkerContext, watchVault, type WorkerContext } from '../src/index.ts';

let dataDir: string;
let ctx: WorkerContext;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'hoard-worker-idx-'));
  ctx = openWorkerContext({ HOARD_DATA_DIR: dataDir });
  mkdirSync(ctx.paths.vault, { recursive: true });
});

afterEach(() => {
  ctx.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('vault indexer', () => {
  test('indexes notes, resolves links & citations, populates FTS, skips unchanged, handles edit & delete', async () => {
    const ownerId = await createOwner(ctx.auth, ctx.db, {
      email: 'owner@test.local',
      password: 'password123',
      name: 'Owner',
    });
    const memberId = await createUserWithPassword(ctx.auth, ctx.db, {
      email: 'alice@test.local',
      password: 'password123',
      name: 'Alice',
      role: 'member',
      groups: ['family'],
    });

    // Seed a work, edition, page text, and an anchor with >300 chars quote to verify truncation.
    const workId = newId();
    const personId = newId();
    const editionId = newId();
    ctx.db
      .insert(schema.people)
      .values({ id: personId, name: 'Daniel Kahneman', nameVariants: [], createdAt: Date.now() })
      .run();
    ctx.db
      .insert(schema.works)
      .values({
        id: workId,
        citekey: 'kahneman2011',
        title: 'Thinking, Fast and Slow',
        year: 2011,
        createdAt: Date.now(),
      })
      .run();
    ctx.db
      .insert(schema.workPeople)
      .values({ workId, personId, role: 'author', position: 0 })
      .run();
    ctx.db
      .insert(schema.editions)
      .values({
        id: editionId,
        workId,
        label: 'First Edition',
        filePath: 'books/kahneman/thinking/book.pdf',
        pageCount: 5,
        pageLabels: ['i', 'ii', '1', '2', '3'],
        ownerId,
        visibility: 'family',
        sharedWith: [],
        isDefault: true,
        createdAt: Date.now(),
      })
      .run();

    const longQuote =
      'System 1 operates automatically and quickly, with little or no effort and no sense of voluntary control. ' +
      'System 2 allocates attention to the effortful mental activities that demand it, including complex computations, ' +
      'deliberate comparisons, careful verification, and sustained concentration across prolonged reading sessions in quiet study.';
    const page3Text = `Introductory paragraph on page two.\n\n${longQuote} Trailing context here.`;
    replaceEditionPages(ctx.db, editionId, ['Front i', 'Front ii', 'Page 1', page3Text, 'Page 3']);

    const qStart = page3Text.indexOf(longQuote);
    const qEnd = qStart + longQuote.length;
    const selector = createQuoteSelector(page3Text, qStart, qEnd);
    insertAnchor(ctx.db, {
      id: 'a7f3k2',
      editionId,
      pageIndex: 3,
      pageLabel: '2',
      start: qStart,
      end: qEnd,
      exact: selector.exact,
      prefix: selector.prefix,
      suffix: selector.suffix,
      paragraph: paragraphNumber(page3Text, qStart),
      rects: [],
      status: 'ok',
      createdBy: ownerId,
    });

    // Ignored directories
    mkdirSync(join(ctx.paths.vault, '.obsidian'), { recursive: true });
    mkdirSync(join(ctx.paths.vault, '.git'), { recursive: true });
    writeFileSync(join(ctx.paths.vault, '.obsidian', 'workspace.md'), '# Ignored');
    writeFileSync(join(ctx.paths.vault, '.git', 'COMMIT.md'), '# Ignored');

    // Vault notes
    mkdirSync(join(ctx.paths.vault, 'notes'), { recursive: true });
    mkdirSync(join(ctx.paths.vault, 'posts'), { recursive: true });

    writeFileSync(
      join(ctx.paths.vault, 'notes', 'target-note.md'),
      `---
title: Heuristics Overview
aliases:
  - Heuristics
owner: alice@test.local
visibility: users
---

# Heuristics Overview

## Cognitive Bias

Details about System 1 and System 2.
`,
    );

    mkdirSync(join(ctx.paths.vault, 'assets'), { recursive: true });
    writeFileSync(join(ctx.paths.vault, 'assets', 'chart.png'), new Uint8Array([0x89, 0x50, 0x4e, 0x47]));

    writeFileSync(
      join(ctx.paths.vault, 'notes', 'source.md'),
      `---
title: Reading Notes
type: note
visibility: users
tags:
  - psych
---

# Reading Notes

See [[Heuristics#Cognitive Bias|Cognitive Bias]], [[notes/target-note]], and [[Missing Note]].
Image: ![[assets/chart.png]]
Citations: [@kahneman2011#a7f3k2], [@kahneman2011, p. ii], [@kahneman2011], [@unknown2025].
`,
    );

    // Conflict copy must be forced to private even if frontmatter says users
    writeFileSync(
      join(ctx.paths.vault, 'notes', 'source.conflict-20261201-120000.md'),
      `---
title: Reading Notes Conflict
visibility: users
---

Conflict copy content.
`,
    );

    writeFileSync(
      join(ctx.paths.vault, 'posts', 'bangla-post.md'),
      `---
title: বাংলা নোট
type: post
visibility: family
---

# বাংলা নোট

রবীন্দ্রনাথ ঠাকুরের গীতাঞ্জলি পাঠ।
`,
    );

    const first = await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    expect(first.totalFiles).toBe(4);
    expect(first.indexed).toBe(4);
    expect(first.skipped).toBe(0);
    expect(first.deleted).toBe(0);

    // Ignored notes were not indexed
    expect(getNoteBySlug(ctx.db, '.obsidian/workspace')).toBeUndefined();
    expect(getNoteBySlug(ctx.db, '.git/COMMIT')).toBeUndefined();

    // Owner and visibility checks
    const targetRow = getNoteBySlug(ctx.db, 'notes/target-note')!;
    expect(targetRow).toBeDefined();
    expect(targetRow.ownerId).toBe(memberId);
    expect(targetRow.visibility).toBe('users');

    const conflictRow = getNoteBySlug(ctx.db, 'notes/source.conflict-20261201-120000')!;
    expect(conflictRow.visibility).toBe('private');

    const sourceRow = getNoteBySlug(ctx.db, 'notes/source')!;
    expect(sourceRow.ownerId).toBe(ownerId);
    expect(sourceRow.visibility).toBe('users');

    // Resolved HTML checks
    expect(sourceRow.html).toContain(
      'href="/n/notes/target-note#cognitive-bias" data-exists="true" title="Heuristics Overview">Cognitive Bias</a>',
    );
    expect(sourceRow.html).toContain(
      'href="/n/notes/target-note" data-exists="true" title="Heuristics Overview">notes/target-note</a>',
    );
    expect(sourceRow.html).toContain('href="/n/Missing%20Note" data-exists="false">Missing Note</a>');
    expect(sourceRow.html).toContain('<img class="embed" src="/f/vault/assets/chart.png" alt="assets/chart.png">');
    expect(sourceRow.html).toContain(
      `href="/read/${editionId}?a=a7f3k2" data-citekey="kahneman2011" data-anchor="a7f3k2"`,
    );
    expect(sourceRow.html).toContain('Kahneman 2011, p. 2, ¶2');
    expect(sourceRow.html).toContain(`href="/read/${editionId}?p=1" data-citekey="kahneman2011"`);
    expect(sourceRow.html).toContain('href="/works/kahneman2011" data-citekey="kahneman2011"');
    expect(sourceRow.html).toContain('class="cite cite-missing" href="/works/unknown2025" data-citekey="unknown2025"');

    // Check 300-char quote truncation in data-quote attribute
    const citeRows = ctx.db
      .select()
      .from(schema.citations)
      .where(eq(schema.citations.noteId, sourceRow.id))
      .all();
    expect(citeRows.length).toBe(4);
    const anchoredCite = citeRows.find((c) => c.anchorId === 'a7f3k2');
    expect(anchoredCite?.workId).toBe(workId);
    expect(anchoredCite?.editionId).toBe(editionId);

    const quoteAttrMatch = sourceRow.html.match(/data-quote="([^"]+)"/);
    expect(quoteAttrMatch).not.toBeNull();
    expect(quoteAttrMatch![1]!.length).toBeLessThanOrEqual(300);
    expect(quoteAttrMatch![1]!.endsWith('…')).toBe(true);

    // Links target_id checks
    const links = ctx.db
      .select()
      .from(schema.noteLinks)
      .where(eq(schema.noteLinks.sourceId, sourceRow.id))
      .all();
    const resolvedTargets = links.filter((l) => l.targetId === targetRow.id);
    expect(resolvedTargets.length).toBe(2);
    const missingLink = links.find((l) => l.target === 'Missing Note');
    expect(missingLink?.targetId).toBeNull();

    // FTS hits including Bangla
    const psychHits = searchNotes(ctx.db, 'Cognitive Bias');
    expect(psychHits.some((h) => h.slug === 'notes/target-note')).toBe(true);
    const banglaHits = searchNotes(ctx.db, 'রবীন্দ্রনাথ');
    expect(banglaHits.some((h) => h.slug === 'posts/bangla-post')).toBe(true);

    // Second run without edits skips everything
    const second = await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    expect(second.indexed).toBe(0);
    expect(second.skipped).toBe(4);
    expect(second.deleted).toBe(0);

    // Create the previously missing note via indexFile -> source.md must be re-rendered!
    writeFileSync(
      join(ctx.paths.vault, 'notes', 'missing-note.md'),
      `---
title: Missing Note
visibility: users
---

Now I exist!
`,
    );
    const singleCreate = await indexFile(ctx.db, ctx.paths.vault, 'notes/missing-note.md');
    expect(singleCreate.status).toBe('indexed');
    expect(singleCreate.reRendered).toContain('notes/source.md');

    const sourceAfterCreate = getNoteBySlug(ctx.db, 'notes/source')!;
    expect(sourceAfterCreate.html).toContain(
      'href="/n/notes/missing-note" data-exists="true" title="Missing Note">Missing Note</a>',
    );

    // Edit target-note.md title -> source.md re-renders with updated title attribute
    writeFileSync(
      join(ctx.paths.vault, 'notes', 'target-note.md'),
      `---
title: Updated Heuristics
aliases:
  - Heuristics
---

# Updated Heuristics
`,
    );
    const singleEdit = await indexFile(ctx.db, ctx.paths.vault, join(ctx.paths.vault, 'notes', 'target-note.md'));
    expect(singleEdit.status).toBe('indexed');
    expect(singleEdit.reRendered).toContain('notes/source.md');
    expect(getNoteBySlug(ctx.db, 'notes/target-note')!.title).toBe('Updated Heuristics');

    // Delete missing-note.md and run indexVault -> row deleted, source.md updated back to data-exists="false"
    rmSync(join(ctx.paths.vault, 'notes', 'missing-note.md'));
    const afterDelete = await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    expect(afterDelete.deleted).toBe(1);
    expect(afterDelete.reRendered).toBe(1);
    expect(getNoteBySlug(ctx.db, 'notes/missing-note')).toBeUndefined();
    expect(getNoteBySlug(ctx.db, 'notes/source')!.html).toContain('data-exists="false">Missing Note</a>');
  });

  test('watchVault indexes modified markdown files after debounce', async () => {
    const indexedBatch: string[] = [];
    const handle = await watchVault({
      db: ctx.db,
      vaultDir: ctx.paths.vault,
      debounceMs: 120,
      onIndexed(results) {
        for (const r of results) indexedBatch.push(`${r.status}:${r.path}`);
      },
    });

    try {
      mkdirSync(join(ctx.paths.vault, 'notes'), { recursive: true });
      writeFileSync(
        join(ctx.paths.vault, 'notes', 'watched.md'),
        '# Watched Note\n\nHello from watcher.\n',
      );
      await Bun.sleep(450);
      expect(getNoteBySlug(ctx.db, 'notes/watched')?.title).toBe('Watched Note');
      expect(indexedBatch.some((e) => e === 'indexed:notes/watched.md')).toBe(true);
    } finally {
      await handle.close();
    }
  });
});
