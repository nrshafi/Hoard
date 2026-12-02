import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Resolves an embed target (`![[target]]`) to a vault-relative file path, or null. */
export interface VaultFileResolver {
  resolve(target: string): string | null;
}

/** Normalise an embed target to a vault-relative path with forward slashes, or null if it is not a plain file path. */
export function normalizeEmbedTarget(raw: string): string | null {
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const segs = cleaned.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.'))) return null;
  if (/\.(md|markdown)$/i.test(cleaned) || !/\.[a-z0-9]+$/i.test(cleaned)) return null;
  return segs.join('/');
}

function walkFiles(dir: string, rel: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const childRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walkFiles(join(dir, e.name), childRel, out);
    else if (e.isFile() && !/\.(md|markdown)$/i.test(e.name)) out.push(childRel);
  }
}

/**
 * Resolve embeds the way the indexer does: the exact vault path if that file exists, otherwise the single file whose
 * path ends with `/<target>` (Obsidian-style short names). Several candidates, or none, give null. The vault is
 * walked at most once per resolver, and only when a short name needs it.
 */
export function createVaultFileResolver(vaultDir: string): VaultFileResolver {
  let files: string[] | null = null;
  const cache = new Map<string, string | null>();
  return {
    resolve(target) {
      const norm = normalizeEmbedTarget(target);
      if (!norm) return null;
      const hit = cache.get(norm);
      if (hit !== undefined) return hit;
      let result: string | null = null;
      try {
        if (existsSync(join(vaultDir, norm)) && statSync(join(vaultDir, norm)).isFile()) result = norm;
      } catch {
        // fall through to the short-name search
      }
      if (!result) {
        if (!files) {
          files = [];
          walkFiles(vaultDir, '', files);
        }
        const lower = norm.toLowerCase();
        const matches = files.filter((f) => {
          const fl = f.toLowerCase();
          return fl === lower || fl.endsWith('/' + lower);
        });
        if (matches.length === 1) result = matches[0]!;
      }
      cache.set(norm, result);
      return result;
    },
  };
}
