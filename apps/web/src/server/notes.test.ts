import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  computeLineDiff,
  ensureFrontmatterOwner,
  extractHeadingsFromHtml,
  formatConflictPath,
  isAllowedNewNoteFolder,
  makeExcerpt,
  sha256Hex,
  validateVaultNotePath,
} from './notes-core';

describe('validateVaultNotePath', () => {
  const vaultRoot = resolve('/tmp/hoard-test-vault');

  test('accepts valid vault-relative markdown paths', () => {
    const res = validateVaultNotePath('notes/heuristics.md', vaultRoot);
    expect(res.relPath).toBe('notes/heuristics.md');
    expect(res.absPath).toBe(resolve(vaultRoot, 'notes', 'heuristics.md'));

    const bangla = validateVaultNotePath('posts/বই-ও-স্মৃতি.md', vaultRoot);
    expect(bangla.relPath).toBe('posts/বই-ও-স্মৃতি.md');
  });

  test('rejects traversal, absolute, backslash, hidden, and non-md paths', () => {
    expect(() => validateVaultNotePath('', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes/foo.txt', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('/notes/foo.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('../secret.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes/../secret.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes\\foo.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('.git/config.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes/.hidden.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes//foo.md', vaultRoot)).toThrow();
    expect(() => validateVaultNotePath('notes/foo\0.md', vaultRoot)).toThrow();
  });
});

describe('isAllowedNewNoteFolder', () => {
  test('allows notes/, journal/, posts/ only', () => {
    expect(isAllowedNewNoteFolder('notes/a.md')).toBe(true);
    expect(isAllowedNewNoteFolder('journal/2026-12-03.md')).toBe(true);
    expect(isAllowedNewNoteFolder('posts/sub/essay.md')).toBe(true);
    expect(isAllowedNewNoteFolder('works/book.md')).toBe(false);
    expect(isAllowedNewNoteFolder('people/author.md')).toBe(false);
    expect(isAllowedNewNoteFolder('root.md')).toBe(false);
  });
});

describe('formatConflictPath', () => {
  test('appends .conflict-yyyymmdd-hhmmss.md next to the original note', () => {
    const dt = new Date(2026, 11, 3, 9, 5, 42);
    expect(formatConflictPath('notes/heuristics.md', dt)).toBe('notes/heuristics.conflict-20261203-090542.md');
    expect(formatConflictPath('journal/2026-12-01.md', dt)).toBe('journal/2026-12-01.conflict-20261203-090542.md');
  });
});

describe('sha256Hex', () => {
  test('produces matching hashes for identical bytes and differs when changed', () => {
    const a = sha256Hex(Buffer.from('hello world', 'utf8'));
    const b = sha256Hex('hello world');
    const c = sha256Hex('hello world!');
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
    expect(a).not.toBe(c);
  });
});

describe('computeLineDiff', () => {
  test('marks identical text as same', () => {
    expect(computeLineDiff('a\nb\nc', 'a\nb\nc')).toEqual([
      { type: 'same', line: 'a' },
      { type: 'same', line: 'b' },
      { type: 'same', line: 'c' },
    ]);
  });

  test('computes minimal additions and removals across lines', () => {
    const oldText = ['line 1', 'line 2', 'line 3', 'line 4'].join('\n');
    const newText = ['line 1', 'line two', 'line 3', 'line 4', 'line 5'].join('\n');
    expect(computeLineDiff(oldText, newText)).toEqual([
      { type: 'same', line: 'line 1' },
      { type: 'remove', line: 'line 2' },
      { type: 'add', line: 'line two' },
      { type: 'same', line: 'line 3' },
      { type: 'same', line: 'line 4' },
      { type: 'add', line: 'line 5' },
    ]);
  });

  test('handles CRLF line endings cleanly', () => {
    expect(computeLineDiff('a\r\nb', 'a\nb')).toEqual([
      { type: 'same', line: 'a' },
      { type: 'same', line: 'b' },
    ]);
  });
});

describe('extractHeadingsFromHtml', () => {
  test('extracts depth, id, and plain heading text', () => {
    const html = `
      <h1 id="title">Main Title</h1>
      <p>Body</p>
      <h2 id="open-questions">Open <code>Questions</code> &amp; Notes</h2>
      <h3 id="কবিতার-ছন্দ">কবিতার ছন্দ</h3>
    `;
    expect(extractHeadingsFromHtml(html)).toEqual([
      { depth: 1, id: 'title', text: 'Main Title' },
      { depth: 2, id: 'open-questions', text: 'Open Questions & Notes' },
      { depth: 3, id: 'কবিতার-ছন্দ', text: 'কবিতার ছন্দ' },
    ]);
  });
});

describe('ensureFrontmatterOwner', () => {
  test('injects owner into existing frontmatter when missing', () => {
    const src = '---\ntitle: Test\nvisibility: family\n---\n\nBody';
    expect(ensureFrontmatterOwner(src, 'member@hoard.local')).toBe(
      '---\ntitle: Test\nvisibility: family\nowner: "member@hoard.local"\n---\n\nBody',
    );
  });

  test('preserves existing owner', () => {
    const src = '---\ntitle: Test\nowner: existing@hoard.local\n---\n\nBody';
    expect(ensureFrontmatterOwner(src, 'member@hoard.local')).toBe(src);
  });

  test('prepends frontmatter block when none exists', () => {
    expect(ensureFrontmatterOwner('# Hello', 'member@hoard.local')).toBe(
      '---\nowner: "member@hoard.local"\n---\n\n# Hello',
    );
  });
});

describe('makeExcerpt', () => {
  test('collapses whitespace and truncates cleanly', () => {
    expect(makeExcerpt('Hello   world\n\nfrom   Hoard', 50)).toBe('Hello world from Hoard');
    expect(makeExcerpt('one two three four five six seven', 18)).toBe('one two three…');
  });
});
