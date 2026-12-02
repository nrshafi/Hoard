import { alignBest, compilePattern, levenshtein, searchApprox } from './approx';
import type { AnchorTarget, ResolvedAnchor } from './types';

/** Fraction of the quote length that may differ in the fuzzy step. */
const MAX_ERROR_RATE = 0.15;
const NEARBY_RADIUS = 2;
const NEARBY_SCORE = 0.9;
const NORMALISED_EXACT_SCORE = 0.89;
const MAX_FUZZY_CANDIDATES = 16;

function isWs(c: number): boolean {
  return (
    c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff
  );
}

interface Normalised {
  text: string;
  /** map[i] = offset in the original string of normalised char i */
  map: Int32Array;
}

/** Collapse whitespace runs to one space and trim, remembering where every kept char came from. */
function normalise(src: string): Normalised {
  const codes = new Uint16Array(src.length);
  const map = new Int32Array(src.length);
  let n = 0;
  let pendingSpace = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i);
    if (isWs(c)) {
      if (n > 0 && pendingSpace < 0) pendingSpace = i;
      continue;
    }
    if (pendingSpace >= 0) {
      codes[n] = 32;
      map[n++] = pendingSpace;
      pendingSpace = -1;
    }
    codes[n] = c;
    map[n++] = i;
  }
  let text = '';
  for (let i = 0; i < n; i += 8192) text += String.fromCharCode.apply(null, codes.subarray(i, Math.min(n, i + 8192)) as unknown as number[]);
  return { text, map: map.subarray(0, n) };
}

/** 0..1: how well the text around a candidate matches the stored prefix and suffix. */
function contextScore(prefix: string, suffix: string, text: string, start: number, end: number): number {
  const before = text.slice(Math.max(0, start - prefix.length), start);
  const after = text.slice(end, end + suffix.length);
  return (similarity(prefix, before) + similarity(suffix, after)) / 2;
}

function similarity(a: string, b: string): number {
  const len = Math.max(a.length, b.length);
  return len === 0 ? 1 : 1 - levenshtein(a, b) / len;
}

interface Candidate {
  pageIndex: number;
  start: number;
  end: number;
  ctx: number;
  quality: number;
}

/** Highest quality, then context, then closest page, then closest offset. */
function better(a: Candidate, b: Candidate | null, target: AnchorTarget): boolean {
  if (!b) return true;
  if (a.quality !== b.quality) return a.quality > b.quality;
  if (a.ctx !== b.ctx) return a.ctx > b.ctx;
  const da = Math.abs(a.pageIndex - target.pageIndex);
  const db = Math.abs(b.pageIndex - target.pageIndex);
  if (da !== db) return da < db;
  return Math.abs(a.start - target.start) < Math.abs(b.start - target.start);
}

function* occurrences(haystack: string, needle: string): Generator<number> {
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    yield i;
    i = haystack.indexOf(needle, i + 1);
  }
}

/**
 * Re-find a quote in (possibly changed) page text.
 * 1. position: still at the stored offsets (score 1)
 * 2. nearby: exact match on pageIndex-2..+2, context breaks ties (score 0.9)
 * 3. fuzzy: whitespace-insensitive match, then approximate match within 15% edit distance over all pages (score < 0.9)
 * 4. otherwise null (orphaned)
 */
export function resolveAnchor(target: AnchorTarget, pages: string[]): ResolvedAnchor | null {
  const { quote, pageIndex, start, end } = target;
  const exact = quote.exact;
  if (!exact) return null;

  if (pages[pageIndex]?.slice(start, end) === exact) {
    return { pageIndex, start, end, method: 'position', score: 1 };
  }

  let best: Candidate | null = null;
  for (let p = Math.max(0, pageIndex - NEARBY_RADIUS); p <= Math.min(pages.length - 1, pageIndex + NEARBY_RADIUS); p++) {
    const text = pages[p]!;
    for (const i of occurrences(text, exact)) {
      const cand: Candidate = {
        pageIndex: p, start: i, end: i + exact.length, quality: 1,
        ctx: contextScore(quote.prefix, quote.suffix, text, i, i + exact.length),
      };
      if (better(cand, best, target)) best = cand;
    }
  }
  if (best) return { pageIndex: best.pageIndex, start: best.start, end: best.end, method: 'nearby', score: NEARBY_SCORE };

  return resolveFuzzy(target, pages);
}

function resolveFuzzy(target: AnchorTarget, pages: string[]): ResolvedAnchor | null {
  const { quote } = target;
  const q = normalise(quote.exact).text;
  const m = q.length;
  if (m === 0) return null;
  const prefix = normalise(quote.prefix).text;
  const suffix = normalise(quote.suffix).text;
  const norms = pages.map(normalise);

  const toResult = (c: Candidate, norm: Normalised, score: number): ResolvedAnchor => ({
    pageIndex: c.pageIndex,
    start: norm.map[c.start]!,
    end: norm.map[c.end - 1]! + 1,
    method: 'fuzzy',
    score,
  });

  // 3a. identical once whitespace is ignored
  let best: Candidate | null = null;
  for (let p = 0; p < pages.length; p++) {
    const norm = norms[p]!;
    for (const i of occurrences(norm.text, q)) {
      const cand: Candidate = {
        pageIndex: p, start: i, end: i + m, quality: 1,
        ctx: contextScore(prefix, suffix, norm.text, i, i + m),
      };
      if (better(cand, best, target)) best = cand;
    }
  }
  if (best) return toResult(best, norms[best.pageIndex]!, NORMALISED_EXACT_SCORE);

  // 3b. approximate (bit-parallel scan of every page, then exact boundaries for the best few candidates)
  const k = Math.floor(m * MAX_ERROR_RATE);
  if (k === 0) return null;
  const pattern = compilePattern(q);
  const hits: { page: number; end: number; distance: number }[] = [];
  for (let p = 0; p < norms.length; p++) {
    for (const h of searchApprox(norms[p]!.text, pattern, k)) hits.push({ page: p, ...h });
  }
  hits.sort((a, b) => a.distance - b.distance);

  let bestScore = 0;
  best = null;
  for (const h of hits.slice(0, MAX_FUZZY_CANDIDATES)) {
    const norm = norms[h.page]!;
    const a = alignBest(norm.text, Math.max(0, h.end - m - h.distance), Math.min(norm.text.length, h.end + h.distance), q);
    if (a.distance > k || a.end <= a.start) continue;
    const ctx = contextScore(prefix, suffix, norm.text, a.start, a.end);
    const quality = 1 - a.distance / m;
    const score = 0.8 * quality + 0.09 * ctx;
    const cand: Candidate = { pageIndex: h.page, start: a.start, end: a.end, ctx, quality: score };
    if (better(cand, best, target)) {
      best = cand;
      bestScore = score;
    }
  }
  return best ? toResult(best, norms[best.pageIndex]!, bestScore) : null;
}
