import type { Frontmatter } from '@hoard/core';
import { parse } from 'yaml';

const VISIBILITIES = new Set(['private', 'family', 'friends', 'users']);
const TYPES = new Set(['note', 'post', 'journal']);

function toStringList(v: unknown): string[] | undefined {
  if (typeof v === 'string') return v.trim() ? [v.trim()] : [];
  if (Array.isArray(v)) {
    return v
      .filter((x) => typeof x === 'string' || typeof x === 'number')
      .map((x) => String(x).trim())
      .filter(Boolean);
  }
  return undefined;
}

/** Parse the YAML between the fences. Never throws; bad YAML gives `{}` plus an error message. */
export function parseFrontmatter(yamlSource: string): { frontmatter: Frontmatter; error?: string } {
  let raw: unknown;
  try {
    raw = parse(yamlSource, { logLevel: 'error', maxAliasCount: 50 });
  } catch (e) {
    return { frontmatter: {}, error: e instanceof Error ? e.message : String(e) };
  }
  if (raw === null || raw === undefined) return { frontmatter: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { frontmatter: {}, error: 'frontmatter must be a YAML mapping' };
  }
  const fm: Frontmatter = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    fm[key] = value;
  }
  const out: Frontmatter = { ...fm };
  if ('title' in fm) {
    if (typeof fm.title === 'string' && fm.title.trim()) out.title = fm.title.trim();
    else if (typeof fm.title === 'number') out.title = String(fm.title);
    else delete out.title;
  }
  if ('type' in fm && !(typeof fm.type === 'string' && TYPES.has(fm.type))) delete out.type;
  if ('visibility' in fm && !(typeof fm.visibility === 'string' && VISIBILITIES.has(fm.visibility))) delete out.visibility;
  for (const key of ['tags', 'aliases'] as const) {
    if (key in fm) {
      const list = toStringList(fm[key]);
      if (list) out[key] = list;
      else delete out[key];
    }
  }
  if ('owner' in fm && typeof fm.owner !== 'string') delete out.owner;
  if ('date' in fm) {
    const d: unknown = fm.date;
    if (d instanceof Date) out.date = d.toISOString().slice(0, 10);
    else if (typeof d !== 'string') delete out.date;
  }
  return { frontmatter: out };
}
