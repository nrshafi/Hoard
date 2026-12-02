import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { LocalFsStore, getPaths, safeJoin, sniffContentType } from '../src/index.ts';

let dir: string;
let store: LocalFsStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hoard-storage-'));
  store = new LocalFsStore(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const text = async (s: ReadableStream<Uint8Array> | null) => (s ? await new Response(s).text() : null);

describe('getPaths', () => {
  test('uses HOARD_DATA_DIR', () => {
    const p = getPaths({ HOARD_DATA_DIR: dir });
    expect(p.root).toBe(resolve(dir));
    expect(p.vault).toBe(join(resolve(dir), 'vault'));
    expect(p.db).toBe(join(resolve(dir), 'db', 'hoard.sqlite'));
  });
  test('resolves a relative HOARD_DATA_DIR from the repo root, not the working directory', () => {
    const repoRoot = getPaths({}).root.replace(/[\\/]data$/, '');
    const previous = process.cwd();
    process.chdir(dir); // scripts run from a package directory, e.g. apps/web
    try {
      const p = getPaths({ HOARD_DATA_DIR: './archive-data' });
      expect(p.root).toBe(join(repoRoot, 'archive-data'));
    } finally {
      process.chdir(previous);
    }
  });
  test('defaults to <repoRoot>/data', () => {
    const p = getPaths({});
    expect(p.root.replace(/\\/g, '/').endsWith('/data')).toBe(true);
    expect(p.library).toBe(join(p.root, 'library'));
    expect(p.derived).toBe(join(p.root, 'derived'));
  });
});

describe('safeJoin', () => {
  test('joins safe keys', () => {
    expect(safeJoin(dir, 'a/b/c.txt')).toBe(join(resolve(dir), 'a', 'b', 'c.txt'));
    expect(safeJoin(dir, 'notes/ভালো.md')).toContain('ভালো.md');
  });
  const bad = ['../x', 'a/../../x', 'a/..', '/etc/passwd', 'C:/Windows', 'C:\\x', '..\\x', 'a\\b', '\\\\srv\\share', 'a\0b', 'a/b:stream'];
  for (const key of bad) {
    test(`rejects ${JSON.stringify(key)}`, () => {
      expect(() => safeJoin(dir, key)).toThrow();
    });
  }
});

describe('sniffContentType', () => {
  test('magic bytes win over extension', () => {
    expect(sniffContentType(new TextEncoder().encode('%PDF-1.7'), 'x.png')).toBe('application/pdf');
    expect(sniffContentType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffContentType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffContentType(new TextEncoder().encode('GIF89a'))).toBe('image/gif');
    expect(sniffContentType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });
  test('extension fallback', () => {
    const none = new Uint8Array(0);
    expect(sniffContentType(none, 'a.md')).toBe('text/markdown; charset=utf-8');
    expect(sniffContentType(none, 'A.TXT')).toBe('text/plain; charset=utf-8');
    expect(sniffContentType(none, 'a.svg')).toBe('image/svg+xml');
    expect(sniffContentType(none, 'a.bin')).toBe('application/octet-stream');
    expect(sniffContentType(none)).toBe('application/octet-stream');
  });
});

describe('LocalFsStore', () => {
  test('put/get/stat/delete round trip', async () => {
    await store.put('a/b/hello.md', 'hello world');
    expect(await text(await store.get('a/b/hello.md'))).toBe('hello world');
    const st = await store.stat('a/b/hello.md');
    expect(st?.size).toBe(11);
    expect(st?.contentType).toBe('text/markdown; charset=utf-8');
    await store.delete('a/b/hello.md');
    expect(await store.stat('a/b/hello.md')).toBeNull();
    expect(await store.get('a/b/hello.md')).toBeNull();
    await store.delete('a/b/hello.md');
  });
  test('stat sniffs magic bytes', async () => {
    await store.put('book', new TextEncoder().encode('%PDF-1.4 rest'));
    expect((await store.stat('book'))?.contentType).toBe('application/pdf');
  });
  test('range reads are end-inclusive', async () => {
    await store.put('r.txt', '0123456789');
    expect(await text(await store.get('r.txt', { start: 2, end: 4 }))).toBe('234');
    expect(await text(await store.get('r.txt', { start: 7 }))).toBe('789');
    expect(await text(await store.get('r.txt', { start: 8, end: 99 }))).toBe('89');
    expect(await text(await store.get('r.txt', { start: 50 }))).toBe('');
  });
  test('put accepts streams and leaves no temp files', async () => {
    const stream = new Blob(['streamed data']).stream() as ReadableStream<Uint8Array>;
    await store.put('s/data.txt', stream);
    expect(await text(await store.get('s/data.txt'))).toBe('streamed data');
    expect(readdirSync(join(dir, 's'))).toEqual(['data.txt']);
  });
  test('put overwrites', async () => {
    await store.put('o.txt', 'one');
    await store.put('o.txt', 'two');
    expect(await text(await store.get('o.txt'))).toBe('two');
  });
  test('list is recursive with forward-slash keys', async () => {
    await store.put('vault/notes/a.md', 'a');
    await store.put('vault/notes/deep/b.md', 'b');
    await store.put('other/c.md', 'c');
    const keys: string[] = [];
    for await (const k of store.list('vault')) keys.push(k);
    expect(keys.sort()).toEqual(['vault/notes/a.md', 'vault/notes/deep/b.md']);
    const all: string[] = [];
    for await (const k of store.list('')) all.push(k);
    expect(all.length).toBe(3);
    const none: string[] = [];
    for await (const k of store.list('missing')) none.push(k);
    expect(none).toEqual([]);
  });
  test('traversal is rejected', async () => {
    await expect(store.get('../x')).rejects.toThrow();
    await expect(store.put('..\\x', 'x')).rejects.toThrow();
  });
});
