import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner, createUserWithPassword } from '@hoard/auth';
import { createQuoteSelector, paragraphNumber } from '@hoard/core';
import { getAnchor, getEdition, getEditionPages, insertAnchor } from '@hoard/db';
import { findUserIdByEmail, type WorkerContext } from '../context.ts';
import { indexVault, type IndexVaultResult } from '../indexer/indexVault.ts';
import { importPdf } from '../library/importPdf.ts';
import { ANCHOR_SPECS, generateSeedBooks } from './pdfs.ts';
import { writeSampleVault } from './vault.ts';

export interface SeedResult {
  owner: { id: string; email: string; password: string; created: boolean };
  family: { id: string; email: string; password: string; created: boolean };
  books: { citekey: string; title: string; editionId: string; pageCount: number; visibility: string }[];
  anchors: { id: string; citekey: string; editionId: string; pageIndex: number; pageLabel: string | null; paragraph: number | null; created: boolean }[];
  vault: { filesWritten: number; totalNotes: number };
  indexResult: IndexVaultResult;
}

function findQuoteSpan(pageText: string, quote: string): { start: number; end: number } | null {
  const exactIdx = pageText.indexOf(quote);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + quote.length };
  }
  const escapedWords = quote
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escapedWords.length === 0) return null;
  const re = new RegExp(escapedWords.join('\\s+'));
  const m = re.exec(pageText);
  if (!m) return null;
  return { start: m.index, end: m.index + m[0].length };
}

export async function seed(ctx: WorkerContext): Promise<SeedResult> {
  const { db, auth, paths } = ctx;

  // 1. Seed owner and family users idempotently.
  const ownerEmail = 'owner@hoard.local';
  const ownerPassword = 'hoard-owner-dev';
  let ownerId = findUserIdByEmail(db, ownerEmail);
  let ownerCreated = false;
  if (!ownerId) {
    ownerId = await createOwner(auth, db, {
      email: ownerEmail,
      password: ownerPassword,
      name: 'Archive Owner',
    });
    ownerCreated = true;
  }

  const familyEmail = 'family@hoard.local';
  const familyPassword = 'hoard-family-dev';
  let familyId = findUserIdByEmail(db, familyEmail);
  let familyCreated = false;
  if (!familyId) {
    familyId = await createUserWithPassword(auth, db, {
      email: familyEmail,
      password: familyPassword,
      name: 'Family Reader',
      role: 'member',
      groups: ['family'],
    });
    familyCreated = true;
  }

  // 2. Generate and import 2 deterministic sample PDFs.
  const generatedBooks = await generateSeedBooks();
  const tempDir = await mkdtemp(join(tmpdir(), 'hoard-seed-pdfs-'));
  const booksSummary: SeedResult['books'] = [];
  const editionByCitekey = new Map<string, string>();

  try {
    for (const book of generatedBooks) {
      const srcPath = join(tempDir, book.filename);
      await writeFile(srcPath, book.bytes);
      const imported = await importPdf({
        db,
        libraryDir: paths.library,
        filePath: srcPath,
        citekey: book.citekey,
        title: book.title,
        authors: [book.author],
        year: book.year,
        editionLabel: book.editionLabel,
        // Only for editions created now: re-seeding must not reset visibility an owner has since changed.
        defaultVisibility: book.visibility,
      });
      editionByCitekey.set(book.citekey, imported.editionId);
      booksSummary.push({
        citekey: book.citekey,
        title: book.title,
        editionId: imported.editionId,
        pageCount: imported.pageCount,
        visibility: getEdition(db, imported.editionId)?.visibility ?? book.visibility,
      });
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  // 3. Create fixed-id anchors by searching extracted page text for each quote.
  const anchorsSummary: SeedResult['anchors'] = [];
  for (const spec of ANCHOR_SPECS) {
    const editionId = editionByCitekey.get(spec.citekey);
    if (!editionId) throw new Error(`Missing edition for citekey ${spec.citekey}`);
    const existing = getAnchor(db, spec.id);
    if (existing) {
      anchorsSummary.push({
        id: existing.id,
        citekey: spec.citekey,
        editionId: existing.editionId,
        pageIndex: existing.pageIndex,
        pageLabel: existing.pageLabel,
        paragraph: existing.paragraph,
        created: false,
      });
      continue;
    }

    const edition = getEdition(db, editionId);
    const pages = getEditionPages(db, editionId);
    let matched: { pageIndex: number; start: number; end: number; text: string } | null = null;
    for (const page of pages) {
      const span = findQuoteSpan(page.text, spec.quote);
      if (span) {
        matched = { pageIndex: page.pageIndex, start: span.start, end: span.end, text: page.text };
        break;
      }
    }
    if (!matched) {
      throw new Error(`Could not find quote for anchor ${spec.id} in ${spec.citekey}`);
    }

    const selector = createQuoteSelector(matched.text, matched.start, matched.end);
    const paragraph = paragraphNumber(matched.text, matched.start);
    const pageLabel = edition?.pageLabels?.[matched.pageIndex] ?? String(matched.pageIndex + 1);

    const row = insertAnchor(db, {
      id: spec.id,
      editionId,
      pageIndex: matched.pageIndex,
      pageLabel,
      start: matched.start,
      end: matched.end,
      exact: selector.exact,
      prefix: selector.prefix,
      suffix: selector.suffix,
      paragraph,
      rects: [],
      status: 'ok',
      createdBy: ownerId,
    });

    anchorsSummary.push({
      id: row.id,
      citekey: spec.citekey,
      editionId: row.editionId,
      pageIndex: row.pageIndex,
      pageLabel: row.pageLabel,
      paragraph: row.paragraph,
      created: true,
    });
  }

  // 4. Write sample vault and run full index.
  const vault = await writeSampleVault(paths.vault);
  const indexResult = await indexVault({
    db,
    vaultDir: paths.vault,
    defaultOwnerId: ownerId,
  });

  return {
    owner: { id: ownerId, email: ownerEmail, password: ownerPassword, created: ownerCreated },
    family: { id: familyId, email: familyEmail, password: familyPassword, created: familyCreated },
    books: booksSummary,
    anchors: anchorsSummary,
    vault,
    indexResult,
  };
}
