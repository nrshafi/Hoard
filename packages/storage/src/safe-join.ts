import { isAbsolute, resolve, sep } from 'node:path';

/**
 * Join a store key onto `root`, throwing on anything that could escape it:
 * NUL, '..' segments, absolute paths, drive letters, UNC / backslash tricks, ':' (NTFS streams).
 * Keys use forward slashes; backslashes are rejected outright.
 */
export function safeJoin(root: string, key: string): string {
  if (key.includes('\0')) throw new Error('Invalid key: NUL byte');
  if (key.includes('\\')) throw new Error('Invalid key: backslash');
  if (key.startsWith('/') || /^[a-zA-Z]:/.test(key) || isAbsolute(key)) throw new Error('Invalid key: absolute path');
  const segments = key.split('/');
  for (const seg of segments) {
    if (seg === '..') throw new Error('Invalid key: path traversal');
    if (seg.includes(':')) throw new Error('Invalid key: colon in segment');
  }
  const base = resolve(root);
  const full = resolve(base, ...segments.filter((s) => s !== '' && s !== '.'));
  if (full !== base && !full.startsWith(base.endsWith(sep) ? base : base + sep)) {
    throw new Error('Invalid key: escapes root');
  }
  return full;
}
