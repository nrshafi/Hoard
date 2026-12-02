import { Database } from 'bun:sqlite';
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as schema from './schema/index.ts';

export type HoardDb = BunSQLiteDatabase<typeof schema>;

export interface DbHandle {
  db: HoardDb;
  sqlite: Database;
  close(): void;
}

/** Folder holding drizzle-kit SQL migrations plus the hand-written FTS migration. */
export const MIGRATIONS_FOLDER = resolve(import.meta.dir, '../drizzle');

/** Open (creating parent dirs) a SQLite file, apply pragmas, run pending migrations. Use ':memory:' for tests. */
export function createDb(path: string): DbHandle {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = new Database(path, { create: true, strict: true });
  sqlite.run('PRAGMA journal_mode = WAL');
  sqlite.run('PRAGMA foreign_keys = ON');
  sqlite.run('PRAGMA busy_timeout = 5000');
  sqlite.run('PRAGMA synchronous = NORMAL');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return { db, sqlite, close: () => sqlite.close(true) };
}

/** Fresh in-memory database with all migrations applied (for tests). */
export function createMemoryDb(): DbHandle {
  return createDb(':memory:');
}
