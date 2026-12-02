import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  deleteNoteByPath,
  eq,
  getNoteByPath,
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
  normalizeVaultPath,
  prepareNoteIndexData,
  renderAndUpdateNoteHtml,
  sha256Hex,
} from './shared.ts';

export interface IndexFileOptions {
  force?: boolean;
  defaultOwnerId?: string;
}

export interface IndexFileResult {
  status: 'indexed' | 'unchanged' | 'deleted' | 'ignored';
  path: string;
  noteId?: string;
  reRendered: string[];
}

function findDependentNotes(
  db: HoardDb,
  excludeNoteId: string | undefined,
  targetIds: Set<string>,
  targetKeys: Set<string>,
): { id: string; path: string }[] {
  const allLinks = db
    .select({
      sourceId: schema.noteLinks.sourceId,
      target: schema.noteLinks.target,
      targetId: schema.noteLinks.targetId,
    })
    .from(schema.noteLinks)
    .all();

  const dependentIds = new Set<string>();
  for (const l of allLinks) {
    if (l.sourceId === excludeNoteId) continue;
    if (l.targetId && targetIds.has(l.targetId)) {
      dependentIds.add(l.sourceId);
      continue;
    }
    const norm = l.target.trim().toLowerCase().replace(/\.md$/i, '');
    if (targetKeys.has(norm)) {
      dependentIds.add(l.sourceId);
    }
  }
  if (dependentIds.size === 0) return [];

  return db
    .select({ id: schema.notes.id, path: schema.notes.path })
    .from(schema.notes)
    .all()
    .filter((n) => dependentIds.has(n.id));
}

/**
 * Reindex a single markdown file (or delete its rows if removed on disk), resolve link targets,
 * render its HTML, and re-render any notes that link to it (by title, alias, slug, or basename).
 */
export async function indexFile(
  db: HoardDb,
  vaultDir: string,
  filePath: string,
  opts?: IndexFileOptions,
): Promise<IndexFileResult> {
  const relPath = normalizeVaultPath(vaultDir, filePath);
  if (isIgnoredRelPath(relPath) || !relPath.endsWith('.md')) {
    return { status: 'ignored', path: relPath, reRendered: [] };
  }

  const absPath = join(vaultDir, relPath);
  const existing = getNoteByPath(db, relPath);

  if (!existsSync(absPath)) {
    if (!existing) {
      return { status: 'deleted', path: relPath, reRendered: [] };
    }
    const targetIds = new Set<string>([existing.id]);
    const targetKeys = collectTargetKeys(existing);
    const dependents = findDependentNotes(db, existing.id, targetIds, targetKeys);

    deleteNoteByPath(db, relPath);
    resolveNoteLinkTargets(db);

    const reRendered: string[] = [];
    if (dependents.length > 0) {
      const ctx = createRenderEnv(db, { vaultFiles: createVaultFileResolver(vaultDir) });
      for (const dep of dependents) {
        const depAbs = join(vaultDir, dep.path);
        if (!existsSync(depAbs)) continue;
        const depSrc = await readFile(depAbs, 'utf8');
        await renderAndUpdateNoteHtml(db, dep.id, depSrc, basename(dep.path, '.md'), ctx);
        reRendered.push(dep.path);
      }
    }

    return { status: 'deleted', path: relPath, noteId: existing.id, reRendered };
  }

  const [bytes, fileStat] = await Promise.all([readFile(absPath), stat(absPath)]);
  const hash = sha256Hex(bytes);

  if (!opts?.force && existing && existing.hash === hash) {
    return { status: 'unchanged', path: relPath, noteId: existing.id, reRendered: [] };
  }

  const targetKeys = new Set<string>();
  if (existing) {
    for (const k of collectTargetKeys(existing)) targetKeys.add(k);
  }

  const mtime = Math.floor(fileStat.mtimeMs);
  const vaultFiles = createVaultFileResolver(vaultDir);
  const prepared = prepareNoteIndexData(db, relPath, new Uint8Array(bytes), mtime, {
    defaultOwnerId: opts?.defaultOwnerId,
    vaultFiles,
  });
  const noteId = upsertNoteIndex(db, prepared.indexData);

  for (const k of collectTargetKeys({
    slug: prepared.indexData.slug,
    title: prepared.indexData.title,
    aliases: prepared.indexData.aliases ?? [],
  })) {
    targetKeys.add(k);
  }

  resolveNoteLinkTargets(db);

  const ctx = createRenderEnv(db, { vaultFiles });
  await renderAndUpdateNoteHtml(db, noteId, prepared.source, prepared.fallbackTitle, ctx);

  const dependents = findDependentNotes(db, noteId, new Set([noteId]), targetKeys);
  const reRendered: string[] = [];
  for (const dep of dependents) {
    const depAbs = join(vaultDir, dep.path);
    if (!existsSync(depAbs)) continue;
    const depSrc = await readFile(depAbs, 'utf8');
    await renderAndUpdateNoteHtml(db, dep.id, depSrc, basename(dep.path, '.md'), ctx);
    reRendered.push(dep.path);
  }

  return { status: 'indexed', path: relPath, noteId, reRendered };
}

/** Reindex every note in the vault that cites `citekey`. */
export async function reindexNotesCiting(
  db: HoardDb,
  vaultDir: string,
  citekey: string,
  opts?: { defaultOwnerId?: string },
): Promise<IndexFileResult[]> {
  const rows = db
    .selectDistinct({ path: schema.notes.path })
    .from(schema.citations)
    .innerJoin(schema.notes, eq(schema.notes.id, schema.citations.noteId))
    .where(eq(schema.citations.citekey, citekey))
    .all();

  const results: IndexFileResult[] = [];
  for (const row of rows) {
    results.push(
      await indexFile(db, vaultDir, row.path, {
        force: true,
        defaultOwnerId: opts?.defaultOwnerId,
      }),
    );
  }
  return results;
}
