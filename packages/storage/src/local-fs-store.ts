import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat as fsStat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { sniffContentType } from './content-type.ts';
import { safeJoin } from './safe-join.ts';

export interface BlobStat {
  size: number;
  mtime: number;
  contentType: string;
}

export interface BlobStore {
  stat(key: string): Promise<BlobStat | null>;
  /** `end` is inclusive, like an HTTP Range header. */
  get(key: string, range?: { start: number; end?: number }): Promise<ReadableStream<Uint8Array> | null>;
  put(key: string, data: Uint8Array | ReadableStream<Uint8Array> | string): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): AsyncIterable<string>;
}

async function statFile(path: string) {
  try {
    const s = await fsStat(path);
    return s.isFile() ? s : null;
  } catch {
    return null;
  }
}

export class LocalFsStore implements BlobStore {
  constructor(private readonly root: string) {}

  async stat(key: string): Promise<BlobStat | null> {
    const path = safeJoin(this.root, key);
    const s = await statFile(path);
    if (!s) return null;
    const head = new Uint8Array(16);
    const fh = await open(path, 'r');
    try {
      const { bytesRead } = await fh.read(head, 0, 16, 0);
      return {
        size: s.size,
        mtime: Math.floor(s.mtimeMs),
        contentType: sniffContentType(head.subarray(0, bytesRead), key),
      };
    } finally {
      await fh.close();
    }
  }

  async get(key: string, range?: { start: number; end?: number }): Promise<ReadableStream<Uint8Array> | null> {
    const path = safeJoin(this.root, key);
    const s = await statFile(path);
    if (!s) return null;
    if (!range) return Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>;
    const start = Math.max(0, range.start);
    const end = Math.min(range.end ?? s.size - 1, s.size - 1);
    if (s.size === 0 || start > end) return new Blob([]).stream() as ReadableStream<Uint8Array>;
    return Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream<Uint8Array>;
  }

  async put(key: string, data: Uint8Array | ReadableStream<Uint8Array> | string): Promise<void> {
    const path = safeJoin(this.root, key);
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${crypto.randomUUID()}.tmp`;
    try {
      if (typeof data === 'string' || data instanceof Uint8Array) {
        await Bun.write(tmp, data);
      } else {
        await pipeline(Readable.fromWeb(data as never), createWriteStream(tmp));
      }
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(safeJoin(this.root, key), { force: true });
  }

  async *list(prefix: string): AsyncIterable<string> {
    const dir = safeJoin(this.root, prefix);
    const base = safeJoin(this.root, '');
    yield* this.walk(dir, base);
  }

  private async *walk(dir: string, base: string): AsyncIterable<string> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) yield* this.walk(full, base);
      else if (e.isFile() && !e.name.endsWith('.tmp')) yield full.slice(base.length + 1).split('\\').join('/');
    }
  }
}
