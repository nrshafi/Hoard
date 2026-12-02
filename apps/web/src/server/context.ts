/**
 * Server-only shared context: one db handle and one Better Auth instance per process.
 * Import this only from server functions, server routes and other `src/server/*` modules.
 *
 *   const { db, auth, paths } = getServerContext();
 *   const viewer = await requireViewer();          // redirects to /login when signed out
 *   const viewer = await getOptionalViewer();      // null when signed out
 */
import { redirect } from '@tanstack/react-router';
import { getRequest } from '@tanstack/react-start/server';
import { createAuth, getViewer, resolveSecret, type HoardAuth } from '@hoard/auth';
import type { Viewer } from '@hoard/core';
import { createDb, type DbHandle, type HoardDb } from '@hoard/db';
import { getPaths } from '@hoard/storage';

export interface ServerContext {
  db: HoardDb;
  handle: DbHandle;
  auth: HoardAuth;
  paths: ReturnType<typeof getPaths>;
  baseURL: string;
}

const KEY = Symbol.for('hoard.serverContext');
type GlobalWithCtx = typeof globalThis & { [KEY]?: ServerContext };

export function getServerContext(): ServerContext {
  // Cached on globalThis so Vite HMR re-evaluating this module does not open a second db handle.
  const g = globalThis as GlobalWithCtx;
  if (!g[KEY]) {
    const paths = getPaths();
    const handle = createDb(paths.db);
    const baseURL = process.env.HOARD_BASE_URL ?? 'http://localhost:3000';
    const auth = createAuth({ db: handle.db, secret: resolveSecret(), baseURL });
    g[KEY] = { db: handle.db, handle, auth, paths, baseURL };
  }
  return g[KEY];
}

export async function getOptionalViewer(): Promise<Viewer | null> {
  const { auth } = getServerContext();
  return getViewer(auth, getRequest().headers);
}

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getOptionalViewer();
  if (!viewer) throw redirect({ to: '/login' });
  return viewer;
}

export async function requireOwner(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (viewer.role !== 'owner') throw new Response('Forbidden', { status: 403 });
  return viewer;
}
