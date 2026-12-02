import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  deleteNoteByPath,
  resolveNoteLinkTargets,
  schema,
  upsertNoteIndex,
  type HoardDb,
} from '@hoard/db';
import { createRenderEnv } from './resolvers.ts';
import { createVaultFileResolver } from './vaultFiles.ts';
import {
  collectTargetKeys,
  isIgnoredRelPath,
  prepareNoteIndexData,
  renderAndUpdateNoteHtml,
  sha256Hex,
} from './shared.ts';

export interface IndexVaultOptions {
  db: HoardDb;
  vaultDir: string;
  force?: boolean;
  defaultOwnerId?: string;
}

export interface IndexVaultResult {
  totalFiles: number;
  indexed: number;
  skipped: number;
  deleted: number;
  reRendered: number;
}

/** Directories that could not be listed (vault-relative, '' for the root). Notes under them must not be deleted. */
async function walkMarkdownFiles(dir: string, rootDir: string, out: string[], failedDirs: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (dir === rootDir) throw new Error(`Cannot read vault directory ${rootDir}: ${err instanceof Error ? err.message : String(err)}`);
    failedDirs.push(dir.slice(rootDir.length + 1).replace(/\\/g, '/'));
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.obsidian' || entry.name === '.git') continue;
      await walkMarkdownFiles(full, rootDir, out, failedDirs);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      const rel = full.slice(rootDir.length + 1).replace(/\\/g, '/');
      if (!isIgnoredRelPath(rel)) out.push(rel);
    }
  }
}

/**
 * Full two-pass scan of the vault:
 * 1. Parse changed (or all if `force`) `.md` files, upsert notes/links/citations/FTS, delete gone files.
 * 2. Resolve `note_links.target_id` and render HTML with resolvers.
 */
export async function indexVault(opts: IndexVaultOptions): Promise<IndexVaultResult> {
  const { db, vaultDir, force = false, defaultOwnerId } = opts;
  const normalizedRoot = join(vaultDir);
  const diskFiles: string[] = [];
  const failedDirs: string[] = [];
  // A missing or unreadable vault root throws here, before anything in the database is touched.
  const rootStat = await stat(normalizedRoot).catch(() => null);
  if (!rootStat?.isDirectory()) throw new Error(`Vault directory not found: ${normalizedRoot}`);
  await walkMarkdownFiles(normalizedRoot, normalizedRoot, diskFiles, failedDirs);
  const vaultFiles = createVaultFileResolver(normalizedRoot);

  const existingRows = db
    .select({
      id: schema.notes.id,
      path: schema.notes.path,
      slug: schema.notes.slug,
      title: schema.notes.title,
      aliases: schema.notes.aliases,
      hash: schema.notes.hash,
      html: schema.notes.html,
    })
    .from(schema.notes)
    .all();

  const existingByPath = new Map(existingRows.map((r) => [r.path, r]));
  const diskSet = new Set(diskFiles);

  const changedIds = new Set<string>();
  const changedTargetKeys = new Set<string>();
  const upsertedSources = new Map<string, { id: string; relPath: string; source: string; fallbackTitle: string }>();

  let indexed = 0;
  let skipped = 0;
  let deleted = 0;

  for (const relPath of diskFiles) {
    const absPath = join(normalizedRoot, relPath);
    const [bytes, fileStat] = await Promise.all([readFile(absPath), stat(absPath)]);
    const hash = sha256Hex(bytes);
    const existing = existingByPath.get(relPath);

    if (!force && existing && existing.hash === hash) {
      skipped++;
      continue;
    }

    if (existing) {
      for (const k of collectTargetKeys(existing)) changedTargetKeys.add(k);
    }

    const mtime = Math.floor(fileStat.mtimeMs);
    const prepared = prepareNoteIndexData(db, relPath, new Uint8Array(bytes), mtime, { defaultOwnerId, vaultFiles });
    const noteId = upsertNoteIndex(db, prepared.indexData);

    changedIds.add(noteId);
    for (const k of collectTargetKeys({
      slug: prepared.indexData.slug,
      title: prepared.indexData.title,
      aliases: prepared.indexData.aliases ?? [],
    })) {
      changedTargetKeys.add(k);
    }

    upsertedSources.set(noteId, {
      id: noteId,
      relPath,
      source: prepared.source,
      fallbackTitle: prepared.fallbackTitle,
    });
    indexed++;
  }

  for (const row of existingRows) {
    if (!diskSet.has(row.path)) {
      // Never delete rows we could not look for (a directory that failed to list).
      if (failedDirs.some((d) => row.path.startsWith(`${d}/`))) continue;
      changedIds.add(row.id);
      for (const k of collectTargetKeys(row)) changedTargetKeys.add(k);
      if (deleteNoteByPath(db, row.path)) deleted++;
    }
  }

  const linkTargetsChanged = resolveNoteLinkTargets(db);

  // Determine which unchanged notes also need HTML re-rendering (because a target was added/edited/deleted,
  // or they have no rendered HTML yet).
  const notesToReRender = new Map<string, string>();
  if (changedIds.size > 0 || linkTargetsChanged > 0) {
    const allLinks = db
      .select({
        sourceId: schema.noteLinks.sourceId,
        target: schema.noteLinks.target,
        targetId: schema.noteLinks.targetId,
      })
      .from(schema.noteLinks)
      .all();

    const affectedSourceIds = new Set<string>();
    for (const l of allLinks) {
      if (l.targetId && changedIds.has(l.targetId)) {
        affectedSourceIds.add(l.sourceId);
        continue;
      }
      const norm = l.target.trim().toLowerCase().replace(/\.md$/i, '');
      if (changedTargetKeys.has(norm)) {
        affectedSourceIds.add(l.sourceId);
      }
    }

    for (const row of existingRows) {
      if (!diskSet.has(row.path)) continue;
      if (upsertedSources.has(row.id)) continue;
      if (!row.html || affectedSourceIds.has(row.id)) {
        notesToReRender.set(row.id, row.path);
      }
    }
  } else {
    for (const row of existingRows) {
      if (diskSet.has(row.path) && !upsertedSources.has(row.id) && !row.html) {
        notesToReRender.set(row.id, row.path);
      }
    }
  }

  let reRendered = 0;
  if (upsertedSources.size > 0 || notesToReRender.size > 0) {
    const ctx = createRenderEnv(db, { vaultFiles });
    for (const item of upsertedSources.values()) {
      await renderAndUpdateNoteHtml(db, item.id, item.source, item.fallbackTitle, ctx);
    }
    for (const [noteId, relPath] of notesToReRender) {
      const absPath = join(normalizedRoot, relPath);
      const source = await readFile(absPath, 'utf8');
      await renderAndUpdateNoteHtml(db, noteId, source, basename(relPath, '.md'), ctx);
      reRendered++;
    }
  }

  return {
    totalFiles: diskFiles.length,
    indexed,
    skipped,
    deleted,
    reRendered,
  };
}
