/**
 * Server-only helpers for the note server functions in ./notes.ts. Never import this from client code:
 * it pulls in node:*, @hoard/db and @hoard/worker. ./notes.ts may import it because TanStack Start strips
 * server-function handlers (and the imports only they use) from the client bundle.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { canEdit, canView, slugify, type NoteType, type Viewer, type Visibility } from '@hoard/core';
import {
  asc,
  desc,
  eq,
  getBacklinks,
  getNoteByPath,
  getNoteBySlug,
  inArray,
  listNotes,
  schema,
  type EditionRow,
  type HoardDb,
} from '@hoard/db';
import { parseNote, renderNote, type Heading, type RenderContext } from '@hoard/markdown';
import { safeJoin } from '@hoard/storage';
import { createRenderContext, createVaultFileResolver, indexFile } from '@hoard/worker';
import { z } from 'zod';
import { visibleWorkIdsFor } from './work-visibility';

export const ALLOWED_NEW_FOLDERS = new Set(['notes', 'journal', 'posts']);
export const VALID_VISIBILITIES = new Set<Visibility>(['private', 'family', 'friends', 'users']);
export const VALID_TYPES = new Set<NoteType>(['note', 'post', 'journal']);

export interface DiffLine {
  type: 'same' | 'remove' | 'add';
  line: string;
}

export interface NoteRefSummary {
  id: string;
  slug: string;
  title: string;
  type: string;
  visibility: Visibility;
  tags: string[];
  mtime: number;
}

export interface PostSummary extends NoteRefSummary {
  date: string | null;
  excerpt: string;
}

export interface CitedWorkSummary {
  citekey: string;
  title: string | null;
  year: number | null;
  authors: string[];
  exists: boolean;
}

export interface NoteDetail {
  id: string;
  path: string;
  slug: string;
  title: string;
  html: string;
  tags: string[];
  type: string;
  visibility: Visibility;
  ownerName: string;
  updated: number;
  date: string | null;
  backlinks: { id: string; slug: string; title: string; type: string }[];
  citedWorks: CitedWorkSummary[];
  headings: Heading[];
  canEdit: boolean;
}

export interface NoteSource {
  path: string;
  slug: string;
  title: string;
  content: string;
  hash: string;
}

export type SaveNoteResult =
  | { conflict: false; path: string; slug: string; hash: string }
  | { conflict: true; conflictPath: string; diff: DiffLine[] };

export interface SuggestionItem {
  insertText: string;
  label: string;
  detail: string;
  badge?: string;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests)
// ---------------------------------------------------------------------------

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Validate a vault-relative markdown note path and join it safely against `vaultRoot`.
 * Rejects empty paths, absolute paths, traversal, backslashes, hidden dot-segments,
 * and non-`.md` paths.
 */
export function validateVaultNotePath(rawPath: string, vaultRoot: string): { relPath: string; absPath: string } {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 400) {
    throw new Error('Note path must be between 1 and 400 characters.');
  }
  if (trimmed.includes('\\')) {
    throw new Error('Note path must use forward slashes.');
  }
  if (!trimmed.endsWith('.md') || trimmed === '.md') {
    throw new Error('Note path must end with .md.');
  }
  const segments = trimmed.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.'))) {
    throw new Error('Note path contains an invalid or hidden segment.');
  }
  const absPath = safeJoin(vaultRoot, trimmed);
  return { relPath: trimmed, absPath };
}

/** Whether `relPath` sits inside one of the member-writable note folders (`notes/`, `journal/`, `posts/`). */
export function isAllowedNewNoteFolder(relPath: string): boolean {
  const slash = relPath.indexOf('/');
  if (slash <= 0) return false;
  const folder = relPath.slice(0, slash);
  const rest = relPath.slice(slash + 1);
  return ALLOWED_NEW_FOLDERS.has(folder) && rest.length > 3 && rest.endsWith('.md');
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Build `<name>.conflict-<yyyymmdd-hhmmss>.md` next to `relPath`. */
export function formatConflictPath(relPath: string, now = new Date()): string {
  const stamp = [
    now.getFullYear(),
    pad2(now.getMonth() + 1),
    pad2(now.getDate()),
    '-',
    pad2(now.getHours()),
    pad2(now.getMinutes()),
    pad2(now.getSeconds()),
  ].join('');
  const base = relPath.endsWith('.md') ? relPath.slice(0, -3) : relPath;
  return `${base}.conflict-${stamp}.md`;
}

/**
 * Simple LCS-based line diff with common prefix/suffix trimming.
 * Falls back to a coarse remove+add block if the changed core exceeds `maxCells`
 * so pathological inputs cannot exhaust memory.
 */
export function computeLineDiff(oldText: string, newText: string, maxCells = 400_000): DiffLine[] {
  const a = oldText.split(/\r?\n/);
  const b = newText.split(/\r?\n/);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) out.push({ type: 'same', line: a[i]! });

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  if (midA.length === 0 && midB.length === 0) {
    // identical
  } else if (midA.length * midB.length > maxCells) {
    for (const line of midA) out.push({ type: 'remove', line });
    for (const line of midB) out.push({ type: 'add', line });
  } else {
    const m = midA.length;
    const n = midB.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const cols = n + 1;
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i * cols + j] = 1 + dp[(i + 1) * cols + (j + 1)]!;
        } else {
          const down = dp[(i + 1) * cols + j]!;
          const right = dp[i * cols + (j + 1)]!;
          dp[i * cols + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        out.push({ type: 'same', line: midA[i]! });
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + (j + 1)]!) {
        out.push({ type: 'remove', line: midA[i]! });
        i++;
      } else {
        out.push({ type: 'add', line: midB[j]! });
        j++;
      }
    }
    while (i < m) out.push({ type: 'remove', line: midA[i++]! });
    while (j < n) out.push({ type: 'add', line: midB[j++]! });
  }

  for (let i = a.length - suffix; i < a.length; i++) {
    out.push({ type: 'same', line: a[i]! });
  }
  return out;
}

export const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
};

export function decodeBasicEntities(s: string): string {
  return s.replace(/&(?:amp|lt|gt|quot|#39|#x27|nbsp);/g, (m) => ENTITY_MAP[m] ?? m);
}

/** Extract heading outline from sanitized note HTML emitted by `@hoard/markdown`. */
export function extractHeadingsFromHtml(html: string): Heading[] {
  const headings: Heading[] = [];
  const re = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi;
  for (const match of html.matchAll(re)) {
    const depth = Number(match[1]);
    const attrs = match[2] ?? '';
    const inner = match[3] ?? '';
    const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
    const id = idMatch?.[1] ?? '';
    const text = decodeBasicEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (id && text) {
      headings.push({ depth, id, text });
    }
  }
  return headings;
}

export function makeExcerpt(text: string, maxChars = 200): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Inject `owner: "<email>"` into YAML frontmatter if `owner` is not already set. */
export function ensureFrontmatterOwner(content: string, email: string): string {
  const parsed = parseNote(content);
  if (typeof parsed.frontmatter.owner === 'string' && parsed.frontmatter.owner.trim()) {
    return content;
  }
  const ownerLine = `owner: ${JSON.stringify(email)}`;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/.exec(content);
  if (fmMatch) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    const bodyStart = fmMatch[0].length;
    const inner = fmMatch[1]!.trimEnd();
    const updatedBlock = inner ? `---${eol}${inner}${eol}${ownerLine}${eol}---` : `---${eol}${ownerLine}${eol}---`;
    return `${updatedBlock}${content.slice(bodyStart)}`;
  }
  const emptyFmMatch = /^---\r?\n---(?=\r?\n|$)/.exec(content);
  if (emptyFmMatch) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    return `---${eol}${ownerLine}${eol}---${content.slice(emptyFmMatch[0].length)}`;
  }
  return `---\n${ownerLine}\n---\n\n${content}`;
}

/** The file on disk no longer has the hash the save was based on. */
export class StaleWriteError extends Error {}

export const pathLocks = new Map<string, Promise<unknown>>();

/** Run `fn` after every earlier call with the same `key` has settled (in-process async mutex). */
export function withPathLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = pathLocks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => {});
  pathLocks.set(key, tail);
  void tail.then(() => {
    if (pathLocks.get(key) === tail) pathLocks.delete(key);
  });
  return run;
}

/**
 * Create `<name>.conflict-<stamp>.md` next to `relPath` with exclusive create ('wx'); when the name is taken (two
 * conflicts in the same second) a numeric suffix is tried: `.conflict-<stamp>-2.md`, `-3`, ... Never overwrites.
 * Returns the vault-relative path that was written.
 */
export async function writeConflictCopy(vaultRoot: string, relPath: string, content: string, now = new Date()): Promise<string> {
  const first = formatConflictPath(relPath, now);
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? first : `${first.slice(0, -3)}-${n}.md`;
    const abs = safeJoin(vaultRoot, candidate);
    await mkdir(dirname(abs), { recursive: true });
    try {
      await writeFile(abs, content, { encoding: 'utf8', flag: 'wx' });
      return candidate;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Could not allocate a conflict copy name');
}

/**
 * Write via temp file + rename. With `expectedHash` the current file is hashed again right before the rename
 * (null = it must not exist) and a mismatch throws StaleWriteError instead of overwriting.
 */
export async function writeFileAtomic(absPath: string, content: string, opts: { expectedHash?: string | null } = {}): Promise<void> {
  const dir = dirname(absPath);
  await mkdir(dir, { recursive: true });
  const tmpPath = join(dir, `.hoard-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await writeFile(tmpPath, content, 'utf8');
    if (opts.expectedHash !== undefined) {
      const current = await readFile(absPath).catch(() => null);
      const currentHash = current ? sha256Hex(current) : null;
      if (currentHash !== opts.expectedHash) throw new StaleWriteError('File changed on disk during save');
    }
    await rename(tmpPath, absPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export function normalizeSlugInput(raw: string): string {
  return raw.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '');
}

export function lookupUserEmail(db: HoardDb, userId: string): string | null {
  const row = db.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId)).get();
  return row?.email ?? null;
}

/**
 * Render context for the editor preview: the author is the current viewer and the audience is the visibility the
 * editor currently has in the frontmatter (default private), so the preview shows what will be saved: nothing the
 * viewer cannot see, and no links that the note's eventual audience could not follow.
 */
export function previewRenderContext(db: HoardDb, viewer: Viewer, content: string, vaultDir: string): RenderContext {
  const raw = parseNote(content).frontmatter.visibility;
  const visibility: Visibility = typeof raw === 'string' && VALID_VISIBILITIES.has(raw as Visibility) ? (raw as Visibility) : 'private';
  return createRenderContext(db, {
    author: viewer,
    audience: { ownerId: viewer.id, visibility },
    vaultFiles: createVaultFileResolver(vaultDir),
  });
}

export function visibleEditionsAndWorks(db: HoardDb, viewer: Viewer) {
  const visibleEditions = new Map<string, EditionRow>();
  const visibleEditionsByWork = new Map<string, EditionRow[]>();
  for (const e of db.select().from(schema.editions).all()) {
    if (!canView(viewer, e)) continue;
    visibleEditions.set(e.id, e);
    const list = visibleEditionsByWork.get(e.workId);
    if (list) list.push(e);
    else visibleEditionsByWork.set(e.workId, [e]);
  }
  return { visibleEditions, visibleEditionsByWork };
}

