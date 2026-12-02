import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { joinTextItems, type TextItemLike } from '@hoard/core';
import {
  eq,
  getEditionPages,
  getNoteBySlug,
  getWorkByCitekey,
  listEditionsForWork,
  schema,
  searchPages,
} from '@hoard/db';
import { extractPdfText, importPdf, indexVault, openWorkerContext, type WorkerContext } from '../src/index.ts';

let dataDir: string;
let ctx: WorkerContext;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'hoard-worker-pdf-'));
  ctx = openWorkerContext({ HOARD_DATA_DIR: dataDir });
  mkdirSync(ctx.paths.vault, { recursive: true });
});

afterEach(() => {
  ctx.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function makeSamplePdfBytes(preface = 'Preface on archival provenance.'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const epoch = new Date('2025-01-01T00:00:00Z');
  doc.setCreationDate(epoch);
  doc.setModificationDate(epoch);
  const font = await doc.embedFont(StandardFonts.TimesRoman);

  const p1 = doc.addPage([612, 792]);
  p1.drawText(preface, { x: 72, y: 720, size: 12, font });
  p1.drawText('Second line of preface.', { x: 72, y: 704, size: 12, font });

  const p2 = doc.addPage([612, 792]);
  p2.drawText('Chapter One: First paragraph line.', { x: 72, y: 720, size: 12, font });
  p2.drawText('Second paragraph after vertical break.', { x: 72, y: 690, size: 12, font });

  doc.catalog.set(
    PDFName.of('PageLabels'),
    doc.context.obj({ Nums: [0, { S: PDFName.of('r') }, 1, { S: PDFName.of('D') }] }),
  );
  return new Uint8Array(await doc.save());
}

describe('import-pdf and text extraction', () => {
  test('extracts text matching joinTextItems, stores edition & FTS, deduplicates re-imports, and reindexes citing notes', async () => {
    const pdfBytes = await makeSamplePdfBytes();
    const srcPdfPath = join(dataDir, 'sample-treatise.pdf');
    writeFileSync(srcPdfPath, pdfBytes);

    // Independent pdfjs-dist extraction with joinTextItems to compare against extractPdfText / importPdf
    type GetDocParams = NonNullable<Parameters<typeof getDocument>[0]> & { isEvalSupported?: boolean };
    const params: GetDocParams = {
      data: new Uint8Array(pdfBytes),
      isEvalSupported: false,
      // the options the browser reader runs with (see extractText.ts)
      disableFontFace: false,
      useSystemFonts: true,
      verbosity: 0,
    };
    const task = getDocument(params);
    const expectedPages: string[] = [];
    try {
      const pdf = await task.promise;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const tc = await page.getTextContent();
        const items = tc.items.filter((it): it is typeof it & TextItemLike => 'str' in it);
        expectedPages.push(joinTextItems(items).text);
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }

    const directExtracted = await extractPdfText(srcPdfPath);
    expect(directExtracted.pageCount).toBe(2);
    expect(directExtracted.pageLabels).toEqual(['i', '1']);
    expect(directExtracted.pages).toEqual(expectedPages);

    // Create a note citing the book BEFORE importing it
    mkdirSync(join(ctx.paths.vault, 'notes'), { recursive: true });
    writeFileSync(
      join(ctx.paths.vault, 'notes', 'study.md'),
      `---
title: Study Note
visibility: family
---

Citing [@vance2025, p. i] and [@vance2025].
`,
    );
    await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
    expect(getNoteBySlug(ctx.db, 'notes/study')!.html).toContain('cite-missing');

    // Import PDF
    const res1 = await importPdf({
      db: ctx.db,
      libraryDir: ctx.paths.library,
      vaultDir: ctx.paths.vault,
      filePath: srcPdfPath,
      citekey: 'vance2025',
      title: 'Archival Provenance',
      authors: ['Clara Vance'],
      year: 2025,
      editionLabel: '2025 Press',
      visibility: 'family',
    });

    expect(res1.updatedExistingEdition).toBe(false);
    expect(res1.pageCount).toBe(2);
    expect(res1.filePath).toBe(`books/clara-vance/archival-provenance/${res1.fileHash.slice(0, 12)}-sample-treatise.pdf`);
    expect(existsSync(join(ctx.paths.library, res1.filePath))).toBe(true);
    expect(res1.reindexedNotes).toBe(1);

    // DB rows & FTS
    const work = getWorkByCitekey(ctx.db, 'vance2025')!;
    expect(work.title).toBe('Archival Provenance');
    const editions = listEditionsForWork(ctx.db, work.id);
    expect(editions.length).toBe(1);
    expect(editions[0]!.pageLabels).toEqual(['i', '1']);
    expect(editions[0]!.isDefault).toBe(true);
    expect(editions[0]!.visibility).toBe('family');

    const storedPages = getEditionPages(ctx.db, res1.editionId);
    expect(storedPages.map((p) => p.text)).toEqual(expectedPages);

    const pageHits = searchPages(ctx.db, 'archival provenance');
    expect(pageHits.length).toBe(1);
    expect(pageHits[0]!.editionId).toBe(res1.editionId);
    expect(pageHits[0]!.pageIndex).toBe(0);

    // Citing note was reindexed and is no longer cite-missing
    const studyNote = getNoteBySlug(ctx.db, 'notes/study')!;
    expect(studyNote.html).not.toContain('cite-missing');
    expect(studyNote.html).toContain(`href="/read/${res1.editionId}?p=0"`);
    expect(studyNote.html).toContain('Vance 2025, p. i');

    // Re-importing same file hash updates instead of duplicating
    const res2 = await importPdf({
      db: ctx.db,
      libraryDir: ctx.paths.library,
      vaultDir: ctx.paths.vault,
      filePath: srcPdfPath,
      citekey: 'vance2025',
      title: 'Archival Provenance',
      authors: ['Clara Vance'],
      year: 2025,
      editionLabel: '2025 Press Revised',
      visibility: 'family',
    });

    expect(res2.updatedExistingEdition).toBe(true);
    expect(res2.editionId).toBe(res1.editionId);
    expect(listEditionsForWork(ctx.db, work.id).length).toBe(1);
    expect(ctx.db.select().from(schema.people).all().length).toBe(1);
    expect(ctx.db.select().from(schema.works).all().length).toBe(1);
    expect(
      ctx.db.select().from(schema.editions).where(eq(schema.editions.id, res1.editionId)).get()!.label,
    ).toBe('2025 Press Revised');
  });

  const baseImport = (filePath: string, extra: Partial<Parameters<typeof importPdf>[0]> = {}) =>
    importPdf({
      db: ctx.db,
      libraryDir: ctx.paths.library,
      filePath,
      citekey: 'same2025',
      title: 'Same Title',
      authors: ['Same Author'],
      ...extra,
    });

  test('different PDFs with the same author, title and file name never overwrite each other', async () => {
    const dirA = join(dataDir, 'a');
    const dirB = join(dataDir, 'b');
    mkdirSync(dirA, { recursive: true });
    mkdirSync(dirB, { recursive: true });
    writeFileSync(join(dirA, 'book.pdf'), await makeSamplePdfBytes('First printing text.'));
    writeFileSync(join(dirB, 'book.pdf'), await makeSamplePdfBytes('Second printing text.'));

    const a = await baseImport(join(dirA, 'book.pdf'), { editionLabel: 'first' });
    const b = await baseImport(join(dirB, 'book.pdf'), { editionLabel: 'second' });
    expect(a.filePath).not.toBe(b.filePath);
    expect(a.editionId).not.toBe(b.editionId);
    expect(new Uint8Array(await Bun.file(join(ctx.paths.library, a.filePath)).arrayBuffer())).toEqual(
      new Uint8Array(await Bun.file(join(dirA, 'book.pdf')).arrayBuffer()),
    );
    expect(new Uint8Array(await Bun.file(join(ctx.paths.library, b.filePath)).arrayBuffer())).toEqual(
      new Uint8Array(await Bun.file(join(dirB, 'book.pdf')).arrayBuffer()),
    );

    // Importing the first again reuses its file instead of writing another one.
    const again = await baseImport(join(dirA, 'book.pdf'));
    expect(again.editionId).toBe(a.editionId);
    expect(again.filePath).toBe(a.filePath);
  });

  test('an invalid PDF is rejected before anything is written', async () => {
    const bad = join(dataDir, 'bad.pdf');
    writeFileSync(bad, '%PDF-1.4 this is not really a pdf');
    await expect(baseImport(bad)).rejects.toThrow();
    expect(existsSync(join(ctx.paths.library, 'books'))).toBe(false);
    expect(ctx.db.select().from(schema.works).all().length).toBe(0);
  });

  test('a database failure removes the file this call wrote', async () => {
    const src = join(dataDir, 'ok.pdf');
    writeFileSync(src, await makeSamplePdfBytes());
    ctx.dbHandle.sqlite.run("CREATE TRIGGER fail_editions BEFORE INSERT ON editions BEGIN SELECT RAISE(ABORT, 'boom'); END");
    await expect(baseImport(src)).rejects.toThrow();
    const dir = join(ctx.paths.library, 'books', 'same-author', 'same-title');
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
    expect(ctx.db.select().from(schema.works).all().length).toBe(0);
  });

  test('re-import keeps visibility unless --visibility is passed; new editions start private', async () => {
    const src = join(dataDir, 'vis.pdf');
    writeFileSync(src, await makeSamplePdfBytes());
    const first = await baseImport(src);
    const edition = () => ctx.db.select().from(schema.editions).where(eq(schema.editions.id, first.editionId)).get()!;
    expect(edition().visibility).toBe('private');

    ctx.db.update(schema.editions).set({ visibility: 'family' }).where(eq(schema.editions.id, first.editionId)).run();
    await baseImport(src); // no visibility passed
    expect(edition().visibility).toBe('family');
    await baseImport(src, { defaultVisibility: 'users' }); // only for new editions
    expect(edition().visibility).toBe('family');
    await baseImport(src, { visibility: 'friends' }); // explicit
    expect(edition().visibility).toBe('friends');
  });
});
