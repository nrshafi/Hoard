/**
 * File serving for the /f/* server routes (server-only).
 *
 * Access rules (every denial, and every missing file, is a plain 404 so existence is never leaked):
 *
 *  /f/edition/<id>   signed in AND canView(viewer, edition).
 *  /f/vault/<path>   signed in AND one of:
 *                      - viewer.role === 'owner' (any non-hidden file inside the vault), or
 *                      - the file is embedded (`![[target]]`) by at least one note that the viewer can view AND
 *                        whose author is the archive owner (role 'owner'), so a member cannot publish a file by
 *                        embedding it in their own note. The match is exact: `note_links.resolved_path`, computed
 *                        by the indexer (exact vault path, else a unique short-name match), must equal the path.
 *                    Markdown files are never served to non-owners (notes are read through /n/*), and paths with a
 *                    dot-prefixed segment (.git, .obsidian) are never served to anyone.
 *
 * Responses: HTTP Range (206 / 416), `Accept-Ranges: bytes`, Content-Type from magic bytes (sniffContentType),
 * `inline` only for PDF and raster images (never SVG/HTML), `nosniff`, `Cache-Control: private`.
 */
import { canView, type Viewer } from '@hoard/core';
import { and, eq, getEdition, schema } from '@hoard/db';
import { LocalFsStore, sniffContentType, type BlobStore } from '@hoard/storage';
import type { HoardDb } from '@hoard/db';
import { getOptionalViewer, getServerContext } from './context';

const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export type RangeResult =
  | { kind: 'none' }
  | { kind: 'range'; start: number; end: number }
  | { kind: 'unsatisfiable' };

/**
 * Parse a single-range `Range` header against a file size. Unknown units and multi-range requests are ignored
 * (full 200 response); malformed or out-of-bounds single ranges are unsatisfiable (416).
 */
export function parseRange(header: string | null, size: number): RangeResult {
  if (!header) return { kind: 'none' };
  const m = /^\s*bytes\s*=\s*(.*)$/i.exec(header);
  if (!m) return { kind: 'none' };
  const spec = m[1]!.trim();
  if (spec.includes(',')) return { kind: 'none' };
  const r = /^(\d*)\s*-\s*(\d*)$/.exec(spec);
  if (!r || (r[1] === '' && r[2] === '')) return { kind: 'unsatisfiable' };
  if (size === 0) return { kind: 'unsatisfiable' };
  if (r[1] === '') {
    // suffix range: the last N bytes
    const n = Number(r[2]);
    if (!Number.isSafeInteger(n) || n === 0) return { kind: 'unsatisfiable' };
    return { kind: 'range', start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(r[1]);
  const end = r[2] === '' ? size - 1 : Math.min(Number(r[2]), size - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'range', start, end };
}

export function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

function contentDisposition(disposition: 'inline' | 'attachment', name: string): string {
  const base = name.split('/').pop() || 'file';
  const ascii = base.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(base)}`;
}

/** Stream `key` from `store` with Range support. `null` means the object does not exist. */
export async function serveBlob(
  store: BlobStore,
  key: string,
  request: Request,
  downloadName: string,
): Promise<Response | null> {
  const stat = await store.stat(key);
  if (!stat) return null;
  const type = stat.contentType;
  const inline = INLINE_TYPES.has(type);
  const headers = new Headers({
    'Content-Type': type,
    'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', downloadName),
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=0, must-revalidate',
    // Nothing served from /f may run script or load anything, even if a browser ignores the type.
    'Content-Security-Policy':
      type === 'application/pdf' ? "default-src 'none'" : "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    ETag: `W/"${stat.size.toString(16)}-${stat.mtime.toString(16)}"`,
    'Last-Modified': new Date(stat.mtime).toUTCString(),
  });

  if (request.headers.get('If-None-Match') === headers.get('ETag')) {
    return new Response(null, { status: 304, headers });
  }

  const range = parseRange(request.headers.get('Range'), stat.size);
  if (range.kind === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${stat.size}`);
    return new Response(null, { status: 416, headers });
  }

  const head = request.method === 'HEAD';
  if (range.kind === 'range') {
    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
    headers.set('Content-Length', String(range.end - range.start + 1));
    const body = head ? null : await store.get(key, { start: range.start, end: range.end });
    if (!head && !body) return null;
    return new Response(body, { status: 206, headers });
  }
  headers.set('Content-Length', String(stat.size));
  const body = head ? null : await store.get(key);
  if (!head && !body) return null;
  return new Response(body, { status: 200, headers });
}

/** True when `path` is a safe-looking vault-relative path (no empty/dot segments, no backslashes, no NUL). */
export function isServableVaultPath(path: string): boolean {
  if (!path || path.includes('\0') || path.includes('\\') || path.startsWith('/')) return false;
  return path.split('/').every((seg) => seg !== '' && !seg.startsWith('.'));
}

/** Vault file rule, see the module comment. */
export function canViewVaultFile(db: HoardDb, viewer: Viewer, path: string): boolean {
  if (!isServableVaultPath(path)) return false;
  if (viewer.role === 'owner') return true;
  if (/\.(md|markdown)$/i.test(path)) return false;
  const rows = db
    .select({ ownerId: schema.notes.ownerId, visibility: schema.notes.visibility })
    .from(schema.noteLinks)
    .innerJoin(schema.notes, eq(schema.notes.id, schema.noteLinks.sourceId))
    .innerJoin(schema.user, eq(schema.user.id, schema.notes.ownerId))
    .where(
      and(eq(schema.noteLinks.embed, true), eq(schema.noteLinks.resolvedPath, path), eq(schema.user.role, 'owner')),
    )
    .all();
  return rows.some((r) => canView(viewer, r));
}

export async function handleEditionFile(request: Request, editionId: string): Promise<Response> {
  const viewer = await getOptionalViewer();
  if (!viewer) return notFound();
  const { db, paths } = getServerContext();
  const edition = getEdition(db, editionId);
  if (!edition || !canView(viewer, edition)) return notFound();
  try {
    const name = edition.filePath.split('/').pop() ?? 'edition.pdf';
    const res = await serveBlob(new LocalFsStore(paths.library), edition.filePath, request, name);
    return res ?? notFound();
  } catch {
    return notFound(); // path traversal in a corrupt row, unreadable file, ...
  }
}

export async function handleVaultFile(request: Request, path: string): Promise<Response> {
  const viewer = await getOptionalViewer();
  if (!viewer) return notFound();
  const { db, paths } = getServerContext();
  // `path` is the router's splat param: already percent-decoded once.
  const decoded = path;
  if (!canViewVaultFile(db, viewer, decoded)) return notFound();
  try {
    const res = await serveBlob(new LocalFsStore(paths.vault), decoded, request, decoded);
    return res ?? notFound();
  } catch {
    return notFound();
  }
}

// Re-exported so tests and callers can reach the sniffer next to the serving code.
export { sniffContentType };
