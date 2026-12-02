import { mkdirSync, watch as fsWatch } from 'node:fs';
import { join, resolve } from 'node:path';
import type { HoardDb } from '@hoard/db';
import { indexFile, type IndexFileResult } from './indexFile.ts';
import { isIgnoredRelPath, normalizeVaultPath } from './shared.ts';

export interface WatchVaultOptions {
  db: HoardDb;
  vaultDir: string;
  debounceMs?: number;
  defaultOwnerId?: string;
  onIndexed?: (results: IndexFileResult[]) => void;
  onError?: (err: unknown) => void;
}

export interface WatchHandle {
  backend: 'parcel' | 'fs';
  close(): Promise<void>;
}

/**
 * Watch the vault directory for `.md` changes using `@parcel/watcher` (falling back to recursive `node:fs.watch`
 * if `@parcel/watcher`'s native binary fails to load), debounced by `debounceMs` (default 300 ms).
 * Ignores `.obsidian/` and `.git/`; conflict copies (`*.conflict-*.md`) are indexed with `visibility: 'private'`.
 */
export async function watchVault(opts: WatchVaultOptions): Promise<WatchHandle> {
  const vaultDir = resolve(opts.vaultDir);
  mkdirSync(vaultDir, { recursive: true });
  const debounceMs = opts.debounceMs ?? 300;

  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<void> = Promise.resolve();
  let closed = false;

  const flush = () => {
    timer = null;
    if (closed || pending.size === 0) return;
    const paths = [...pending];
    pending.clear();

    queue = queue.then(async () => {
      if (closed) return;
      const results: IndexFileResult[] = [];
      for (const relPath of paths) {
        try {
          const res = await indexFile(opts.db, vaultDir, relPath, {
            defaultOwnerId: opts.defaultOwnerId,
          });
          results.push(res);
        } catch (err) {
          opts.onError?.(err);
        }
      }
      if (results.length > 0) opts.onIndexed?.(results);
    });
  };

  const enqueuePath = (rawPath: string) => {
    if (closed || !rawPath.endsWith('.md')) return;
    let relPath: string;
    try {
      relPath = normalizeVaultPath(vaultDir, rawPath);
    } catch {
      return;
    }
    if (isIgnoredRelPath(relPath)) return;
    pending.add(relPath);
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  };

  try {
    const parcelWatcher = (await import('@parcel/watcher')).default;
    const sub = await parcelWatcher.subscribe(
      vaultDir,
      (err, events) => {
        if (err) {
          opts.onError?.(err);
          return;
        }
        for (const ev of events) {
          enqueuePath(ev.path);
        }
      },
      {
        ignore: [join(vaultDir, '.obsidian'), join(vaultDir, '.git')],
      },
    );

    return {
      backend: 'parcel',
      async close() {
        closed = true;
        if (timer) clearTimeout(timer);
        await sub.unsubscribe();
        await queue;
      },
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(
      `[hoard/worker] @parcel/watcher failed to load (${reason}); falling back to recursive node:fs.watch. Run \`bun pm untrusted\` to check blocked install scripts.`,
    );
    const watcher = fsWatch(vaultDir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      enqueuePath(typeof filename === 'string' ? filename : String(filename));
    });

    return {
      backend: 'fs',
      async close() {
        closed = true;
        if (timer) clearTimeout(timer);
        watcher.close();
        await queue;
      },
    };
  }
}
