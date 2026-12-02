import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { slugify, type Visibility } from '@hoard/core';
import { and, eq, newId, replaceEditionPages, schema, sql, type HoardDb } from '@hoard/db';
import { LocalFsStore, sniffContentType } from '@hoard/storage';
import { resolveDefaultOwnerId } from '../context.ts';
import { reindexNotesCiting } from '../indexer/indexFile.ts';
import { extractPdfText } from './extractText.ts';

export interface ImportPdfOptions {
  db: HoardDb;
  libraryDir: string;
  vaultDir?: string;
  filePath: string;
  citekey: string;
  title: string;
  authors: string[];
  year?: number | null;
  editionLabel?: string | null;
  isbn?: string | null;
  publisher?: string | null;
  language?: string | null;
  /** Applied to an existing edition only when passed explicitly; a new edition without it uses `defaultVisibility`. */
  visibility?: Visibility;
  /** Visibility for a newly created edition when `visibility` is not passed (default private). */
  defaultVisibility?: Visibility;
  ownerId?: string;
  pageLabels?: (string | null)[] | null;
}

export interface ImportPdfResult {
  workId: string;
  editionId: string;
  personIds: string[];
  citekey: string;
  filePath: string;
  fileHash: string;
  pageCount: number;
  updatedExistingEdition: boolean;
  reindexedNotes: number;
}

/**
 * Import a PDF into the library store, extract page text into SQLite + FTS,
 * upsert person/work/work_people/edition rows (idempotent by fileHash), and
 * reindex notes citing the work's citekey.
 *
 * Files are stored as `books/<author>/<title>/<hash12>-<basename>`, so two different PDFs with the same author,
 * title and file name never share a path. Nothing is written until the PDF has been read and its text extracted;
 * a file written by this call is removed again if the database work fails.
 */
export async function importPdf(opts: ImportPdfOptions): Promise<ImportPdfResult> {
  const citekey = opts.citekey.trim();
  const title = opts.title.trim();
  if (!citekey) throw new Error('citekey is required');
  if (!title) throw new Error('title is required');

  const authorNames = opts.authors.map((a) => a.trim()).filter(Boolean);
  const bytes = new Uint8Array(await readFile(opts.filePath));
  const fileName = basename(opts.filePath);
  const mime = sniffContentType(bytes.subarray(0, 16), fileName);
  if (mime !== 'application/pdf') {
    throw new Error(`Expected a PDF file (${opts.filePath}), detected ${mime}`);
  }

  const fileHash = createHash('sha256').update(bytes).digest('hex');
  const fileSize = bytes.byteLength;

  // Validate first: a file pdf.js cannot read is never stored.
  const extracted = await extractPdfText(bytes);

  const authorSlug = slugify(authorNames[0] ?? 'unknown') || 'unknown';
  const titleSlug = slugify(title) || 'untitled';
  const store = new LocalFsStore(opts.libraryDir);
  const sameBytes = async (key: string): Promise<boolean | null> => {
    const stat = await store.stat(key);
    if (!stat) return null;
    if (stat.size !== fileSize) return false;
    const stream = await store.get(key);
    if (!stream) return null;
    const existing = new Uint8Array(await new Response(stream).arrayBuffer());
    return createHash('sha256').update(existing).digest('hex') === fileHash;
  };

  // An edition we already have for this work + hash keeps its file when that file is still intact.
  const priorWork = opts.db.select().from(schema.works).where(eq(schema.works.citekey, citekey)).get();
  const priorEdition = priorWork
    ? opts.db
        .select()
        .from(schema.editions)
        .where(and(eq(schema.editions.workId, priorWork.id), eq(schema.editions.fileHash, fileHash)))
        .get()
    : undefined;
  const keepPriorPath = priorEdition ? (await sameBytes(priorEdition.filePath)) === true : false;

  const libraryRelPath = keepPriorPath
    ? priorEdition!.filePath
    : `books/${authorSlug}/${titleSlug}/${fileHash.slice(0, 12)}-${fileName}`;
  let wroteFile = false;
  if (!keepPriorPath) {
    const present = await sameBytes(libraryRelPath);
    if (present === false) throw new Error(`Library file ${libraryRelPath} already exists with different content`);
    if (present === null) {
      await store.put(libraryRelPath, bytes);
      wroteFile = true;
    }
  }
  const pageLabels = opts.pageLabels ?? extracted.pageLabels ?? null;
  const defaultOwnerId = opts.ownerId ?? resolveDefaultOwnerId(opts.db);
  const now = Date.now();

  let imported: { workId: string; editionId: string; personIds: string[]; updatedExistingEdition: boolean };
  try {
    imported = opts.db.transaction((tx) => {
    const result = ((): typeof imported => {
    const resolvedPersonIds: string[] = [];
    for (const name of authorNames) {
      const existingPerson = tx
        .select({ id: schema.people.id })
        .from(schema.people)
        .where(sql`lower(${schema.people.name}) = ${name.toLowerCase()}`)
        .get();
      if (existingPerson) {
        resolvedPersonIds.push(existingPerson.id);
      } else {
        const id = newId();
        tx.insert(schema.people)
          .values({ id, name, nameVariants: [], createdAt: now })
          .run();
        resolvedPersonIds.push(id);
      }
    }

    const existingWork = tx
      .select()
      .from(schema.works)
      .where(eq(schema.works.citekey, citekey))
      .get();

    let resolvedWorkId: string;
    if (existingWork) {
      resolvedWorkId = existingWork.id;
      tx.update(schema.works)
        .set({
          title,
          year: opts.year !== undefined ? opts.year : existingWork.year,
          language: opts.language !== undefined ? opts.language : existingWork.language,
        })
        .where(eq(schema.works.id, resolvedWorkId))
        .run();
    } else {
      resolvedWorkId = newId();
      tx.insert(schema.works)
        .values({
          id: resolvedWorkId,
          citekey,
          title,
          year: opts.year ?? null,
          language: opts.language ?? null,
          createdAt: now,
        })
        .run();
    }

    for (let position = 0; position < resolvedPersonIds.length; position++) {
      const personId = resolvedPersonIds[position]!;
      tx.insert(schema.workPeople)
        .values({ workId: resolvedWorkId, personId, role: 'author', position })
        .onConflictDoUpdate({
          target: [schema.workPeople.workId, schema.workPeople.personId, schema.workPeople.role],
          set: { position },
        })
        .run();
    }

    const existingEdition = tx
      .select()
      .from(schema.editions)
      .where(and(eq(schema.editions.workId, resolvedWorkId), eq(schema.editions.fileHash, fileHash)))
      .get();

    if (existingEdition) {
      tx.update(schema.editions)
        .set({
          label: opts.editionLabel !== undefined ? opts.editionLabel : existingEdition.label,
          isbn: opts.isbn !== undefined ? opts.isbn : existingEdition.isbn,
          publisher: opts.publisher !== undefined ? opts.publisher : existingEdition.publisher,
          language: opts.language !== undefined ? opts.language : existingEdition.language,
          filePath: libraryRelPath,
          fileSize,
          mime,
          pageCount: extracted.pageCount,
          pageLabels,
          visibility: opts.visibility ?? existingEdition.visibility,
          ownerId: opts.ownerId ?? existingEdition.ownerId,
        })
        .where(eq(schema.editions.id, existingEdition.id))
        .run();
      return {
        workId: resolvedWorkId,
        editionId: existingEdition.id,
        personIds: resolvedPersonIds,
        updatedExistingEdition: true,
      };
    }

    const existingDefault = tx
      .select({ id: schema.editions.id })
      .from(schema.editions)
      .where(and(eq(schema.editions.workId, resolvedWorkId), eq(schema.editions.isDefault, true)))
      .get();

    const newEditionId = newId();
    tx.insert(schema.editions)
      .values({
        id: newEditionId,
        workId: resolvedWorkId,
        label: opts.editionLabel ?? null,
        isbn: opts.isbn ?? null,
        publisher: opts.publisher ?? null,
        language: opts.language ?? null,
        filePath: libraryRelPath,
        fileHash,
        fileSize,
        mime,
        pageCount: extracted.pageCount,
        pageLabels,
        ownerId: defaultOwnerId,
        visibility: opts.visibility ?? opts.defaultVisibility ?? 'private',
        sharedWith: [],
        isDefault: !existingDefault,
        createdAt: now,
      })
      .run();

    return {
      workId: resolvedWorkId,
      editionId: newEditionId,
      personIds: resolvedPersonIds,
      updatedExistingEdition: false,
    };
    })();
    replaceEditionPages(tx as unknown as HoardDb, result.editionId, extracted.pages);
    return result;
    });
  } catch (err) {
    // Do not leave a file behind that no edition row points at.
    if (wroteFile) await store.delete(libraryRelPath).catch(() => {});
    throw err;
  }
  const { workId, editionId, personIds, updatedExistingEdition } = imported;

  let reindexedNotes = 0;
  if (opts.vaultDir && existsSync(opts.vaultDir)) {
    const res = await reindexNotesCiting(opts.db, opts.vaultDir, citekey, { defaultOwnerId });
    reindexedNotes = res.length;
  }

  return {
    workId,
    editionId,
    personIds,
    citekey,
    filePath: libraryRelPath,
    fileHash,
    pageCount: extracted.pageCount,
    updatedExistingEdition,
    reindexedNotes,
  };
}
