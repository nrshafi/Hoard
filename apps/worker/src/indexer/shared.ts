import { createHash } from 'node:crypto';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import type { Visibility } from '@hoard/core';
import {
  eq,
  getAnchor,
  getWorkByCitekey,
  listEditionsForWork,
  schema,
  type HoardDb,
  type NoteCitationInput,
  type NoteIndexData,
} from '@hoard/db';
import { parseNote, renderNote, type ParsedNote } from '@hoard/markdown';
import type { RenderEnv } from './resolvers.ts';
import type { VaultFileResolver } from './vaultFiles.ts';
import { findUserIdByEmail, resolveDefaultOwnerId } from '../context.ts';

const VALID_VISIBILITIES = new Set<Visibility>(['private', 'family', 'friends', 'users']);
const IGNORED_DIRS = new Set(['.obsidian', '.git']);
const CONFLICT_RE = /\.conflict-[^/]+\.md$/i;

export function isConflictCopy(relPath: string): boolean {
  return CONFLICT_RE.test(relPath);
}

export function isIgnoredRelPath(relPath: string): boolean {
  const parts = relPath.split('/');
  return parts.some((p) => IGNORED_DIRS.has(p));
}

export function normalizeVaultPath(vaultDir: string, filePath: string): string {
  const root = resolve(vaultDir);
  const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath);
  const rel = relative(root, abs).replace(/\\/g, '/');
  if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) {
    throw new Error(`Path ${filePath} is outside vault ${vaultDir}`);
  }
  return rel;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeStringList(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.filter((v): v is string => typeof v === 'string').map((s) => s.trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return [val.trim()];
  }
  return [];
}

function resolveVisibility(raw: unknown, relPath: string): Visibility {
  if (isConflictCopy(relPath)) return 'private';
  if (typeof raw === 'string' && VALID_VISIBILITIES.has(raw as Visibility)) {
    return raw as Visibility;
  }
  return 'private';
}

function resolveNoteType(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return 'note';
}

export interface PreparedNote {
  relPath: string;
  fallbackTitle: string;
  source: string;
  parsed: ParsedNote;
  indexData: NoteIndexData;
}

export function prepareNoteIndexData(
  db: HoardDb,
  relPath: string,
  bytes: Uint8Array,
  mtime: number,
  opts?: { defaultOwnerId?: string; vaultFiles?: VaultFileResolver },
): PreparedNote {
  const hash = sha256Hex(bytes);
  const source = new TextDecoder().decode(bytes);
  const fallbackTitle = basename(relPath, '.md');
  const slug = relPath.slice(0, -'.md'.length);
  const parsed = parseNote(source, { fallbackTitle });
  const fm = parsed.frontmatter;

  const ownerEmail = typeof fm.owner === 'string' ? fm.owner : undefined;
  const ownerId =
    (ownerEmail ? findUserIdByEmail(db, ownerEmail) : undefined) ??
    opts?.defaultOwnerId ??
    resolveDefaultOwnerId(db);

  const visibility = resolveVisibility(fm.visibility, relPath);
  const type = resolveNoteType(fm.type);
  const tags = normalizeStringList(fm.tags);
  const aliases = normalizeStringList(fm.aliases);

  const links = parsed.links.map((l) => ({
    target: l.target,
    heading: l.heading ?? null,
    targetId: null,
    embed: l.embed,
    resolvedPath: l.embed ? (opts?.vaultFiles?.resolve(l.target) ?? null) : null,
  }));

  const citationsList: NoteCitationInput[] = [];
  for (const group of parsed.citations) {
    for (const item of group.items) {
      const work = getWorkByCitekey(db, item.citekey);
      const workEditions = work ? listEditionsForWork(db, work.id) : [];
      const defaultEdition = workEditions[0];
      // An anchor only counts when it sits in an edition of the cited work.
      const found = item.anchorId ? getAnchor(db, item.anchorId) : undefined;
      const anchor = found && workEditions.some((e) => e.id === found.editionId) ? found : undefined;
      citationsList.push({
        citekey: item.citekey,
        workId: work?.id ?? null,
        editionId: anchor?.editionId ?? defaultEdition?.id ?? null,
        anchorId: anchor?.id ?? null,
        locator: item.locator ?? null,
        raw: group.raw,
      });
    }
  }

  return {
    relPath,
    fallbackTitle,
    source,
    parsed,
    indexData: {
      path: relPath,
      slug,
      title: parsed.title,
      type,
      visibility,
      ownerId,
      tags,
      aliases,
      frontmatter: fm,
      hash,
      html: '',
      text: parsed.text,
      mtime,
      links,
      citations: citationsList,
    },
  };
}

export async function renderAndUpdateNoteHtml(
  db: HoardDb,
  noteId: string,
  source: string,
  fallbackTitle: string,
  env: RenderEnv,
): Promise<string> {
  // The stored HTML is shared by everyone who can open the note, so render it for the note's own author and audience.
  const note = db
    .select({ ownerId: schema.notes.ownerId, visibility: schema.notes.visibility })
    .from(schema.notes)
    .where(eq(schema.notes.id, noteId))
    .get();
  if (!note) return '';
  const rendered = await renderNote(source, env.forNote(note), { fallbackTitle });
  db.update(schema.notes).set({ html: rendered.html }).where(eq(schema.notes.id, noteId)).run();
  return rendered.html;
}

export function collectTargetKeys(note: {
  slug: string;
  title: string;
  aliases: string[];
}): Set<string> {
  const keys = new Set<string>();
  const add = (k: string) => {
    const norm = k.trim().toLowerCase();
    if (norm) keys.add(norm);
  };
  add(note.slug);
  add(note.slug.split('/').pop() ?? '');
  add(note.title);
  for (const a of note.aliases) add(a);
  return keys;
}
