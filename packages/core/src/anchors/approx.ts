/**
 * Approximate substring matching (edit distance), pure JS, no runtime dependencies.
 *
 * `searchApprox` is Myers' bit-parallel algorithm in Hyyro's blocked form (32 pattern rows per block) with Sellers'
 * semi-global initialisation (the text may start anywhere), so one pass over a page finds every end position whose best
 * matching substring is within `k` edits. `alignBest` then recovers the exact boundaries of a candidate with a small DP
 * and traceback over a window around it.
 */

export interface ApproxHit {
  /** exclusive end offset in the searched text */
  end: number;
  distance: number;
}

export interface Alignment {
  start: number;
  end: number;
  distance: number;
}

export interface Pattern {
  text: string;
  blocks: number;
  /** char code -> row index into `peq` (0 = char not in pattern) */
  slot: Int32Array;
  peq: Int32Array;
  lastHigh: number;
}

export function compilePattern(text: string): Pattern {
  const m = text.length;
  const blocks = Math.ceil(m / 32);
  const slot = new Int32Array(65536);
  let rows = 1;
  for (let i = 0; i < m; i++) {
    const c = text.charCodeAt(i);
    if (slot[c] === 0) slot[c] = rows++;
  }
  const peq = new Int32Array(rows * blocks);
  for (let i = 0; i < m; i++) {
    peq[slot[text.charCodeAt(i)]! * blocks + (i >> 5)]! |= 1 << (i & 31);
  }
  return { text, blocks, slot, peq, lastHigh: 1 << ((m - 1) & 31) };
}

/**
 * Scan `text` for substrings within `k` edits of the pattern. Returns one hit per cluster of nearby qualifying end
 * positions (the end with the smallest distance; earliest on ties).
 */
export function searchApprox(text: string, pat: Pattern, k: number): ApproxHit[] {
  const m = pat.text.length;
  const n = text.length;
  const B = pat.blocks;
  const { slot, peq, lastHigh } = pat;
  const pv = new Int32Array(B).fill(-1);
  const mv = new Int32Array(B);
  const hits: ApproxHit[] = [];
  const gap = Math.max(2, m >> 1);
  let score = m;
  let bestD = Infinity;
  let bestEnd = -1;
  let lastQual = -1e9;
  const last = B - 1;

  for (let j = 0; j < n; j++) {
    const row = slot[text.charCodeAt(j)]! * B;
    let hin = 0;
    for (let b = 0; b < B; b++) {
      let eq = peq[row + b]!;
      const p = pv[b]!;
      const mvb = mv[b]!;
      const xv = eq | mvb;
      if (hin < 0) eq |= 1;
      const xh = (((eq & p) + p) ^ p) | eq;
      let ph = mvb | ~(xh | p);
      let mh = p & xh;
      const high = b === last ? lastHigh : 0x80000000 | 0;
      let hout = 0;
      if (ph & high) hout = 1;
      else if (mh & high) hout = -1;
      ph <<= 1;
      mh <<= 1;
      if (hin < 0) mh |= 1;
      else if (hin > 0) ph |= 1;
      pv[b] = mh | ~(xv | ph);
      mv[b] = ph & xv;
      hin = hout;
    }
    score += hin;
    if (score <= k) {
      if (j - lastQual > gap && bestEnd >= 0) {
        hits.push({ end: bestEnd, distance: bestD });
        bestD = Infinity;
      }
      lastQual = j;
      if (score < bestD) {
        bestD = score;
        bestEnd = j + 1;
      }
    }
  }
  if (bestEnd >= 0) hits.push({ end: bestEnd, distance: bestD });
  return hits;
}

/**
 * Best alignment of `pat` against any substring of `text[from, to)`: minimal edit distance, boundaries recovered by
 * traceback. Ties prefer an end whose last char equals the pattern's last char, and diagonal moves in the traceback,
 * which keeps boundaries tight on matching characters.
 */
export function alignBest(text: string, from: number, to: number, pat: string): Alignment {
  const m = pat.length;
  const W = to - from;
  const stride = W + 1;
  const D = new Uint16Array((m + 1) * stride);
  for (let i = 1; i <= m; i++) {
    D[i * stride] = i;
    const pc = pat.charCodeAt(i - 1);
    for (let j = 1; j <= W; j++) {
      const sub = D[(i - 1) * stride + j - 1]! + (text.charCodeAt(from + j - 1) === pc ? 0 : 1);
      const del = D[(i - 1) * stride + j]! + 1;
      const ins = D[i * stride + j - 1]! + 1;
      D[i * stride + j] = sub < del ? (sub < ins ? sub : ins) : del < ins ? del : ins;
    }
  }
  let bestJ = 0;
  let bestD = D[m * stride]!;
  const lastCh = pat.charCodeAt(m - 1);
  for (let j = 1; j <= W; j++) {
    const d = D[m * stride + j]!;
    if (d < bestD || (d === bestD && text.charCodeAt(from + j - 1) === lastCh && text.charCodeAt(from + bestJ - 1) !== lastCh)) {
      bestD = d;
      bestJ = j;
    }
  }
  let i = m;
  let j = bestJ;
  while (i > 0 && j > 0) {
    const cur = D[i * stride + j]!;
    const same = text.charCodeAt(from + j - 1) === pat.charCodeAt(i - 1);
    if (cur === D[(i - 1) * stride + j - 1]! + (same ? 0 : 1)) {
      i--;
      j--;
    } else if (cur === D[(i - 1) * stride + j]! + 1) i--;
    else j--;
  }
  return { start: from + j, end: from + bestJ, distance: bestD };
}

/** Plain Levenshtein distance for short strings (context comparison). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Uint16Array(b.length + 1);
  let cur = new Uint16Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ac = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const sub = prev[j - 1]! + (ac === b.charCodeAt(j - 1) ? 0 : 1);
      const del = prev[j]! + 1;
      const ins = cur[j - 1]! + 1;
      cur[j] = sub < del ? (sub < ins ? sub : ins) : del < ins ? del : ins;
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]!;
}
