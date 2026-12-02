import { createAuth, resolveSecret, type HoardAuth } from '@hoard/auth';
import { asc, createDb, eq, schema, type DbHandle, type HoardDb } from '@hoard/db';
import { getPaths, type HoardPaths } from '@hoard/storage';

export interface WorkerContext {
  paths: HoardPaths;
  dbHandle: DbHandle;
  db: HoardDb;
  auth: HoardAuth;
  baseUrl: string;
  close(): void;
}

export function resolveBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.HOARD_BASE_URL?.trim();
  const base = raw || 'http://localhost:3000';
  return base.replace(/\/+$/, '');
}

/** Open storage paths, SQLite DB (with migrations), and Better Auth instance. */
export function openWorkerContext(env: Record<string, string | undefined> = process.env): WorkerContext {
  const paths = getPaths(env);
  const dbHandle = createDb(paths.db);
  const baseUrl = resolveBaseUrl(env);
  const auth = createAuth({
    db: dbHandle.db,
    secret: resolveSecret(env),
    baseURL: baseUrl,
  });
  return {
    paths,
    dbHandle,
    db: dbHandle.db,
    auth,
    baseUrl,
    close: () => dbHandle.close(),
  };
}

/** Look up the first user with role 'owner', or undefined if none exists yet. */
export function findOwnerUser(db: HoardDb): { id: string; email: string; name: string } | undefined {
  return db
    .select({ id: schema.user.id, email: schema.user.email, name: schema.user.name })
    .from(schema.user)
    .where(eq(schema.user.role, 'owner'))
    .orderBy(asc(schema.user.createdAt), asc(schema.user.id))
    .get();
}

/** Look up a user id by email (case-insensitive). */
export function findUserIdByEmail(db: HoardDb, email: string): string | undefined {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return undefined;
  return db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, normalized))
    .get()?.id;
}

export function resolveDefaultOwnerId(db: HoardDb, fallback = 'owner'): string {
  return findOwnerUser(db)?.id ?? fallback;
}
