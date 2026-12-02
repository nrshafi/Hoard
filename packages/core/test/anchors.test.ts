import { describe, expect, test } from 'bun:test';
import { createQuoteSelector, newAnchorId, resolveAnchor, type AnchorTarget } from '../src/index';
import { alignBest, compilePattern, levenshtein, searchApprox } from '../src/anchors/approx';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYLLABLES = ['ka', 'lo', 'mi', 'ten', 'sor', 'vap', 'dun', 're', 'phi', 'zel', 'qua', 'bor', 'ex', 'ul', 'tra', 'nim'];
function words(rand: () => number, n: number): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let w = '';
    for (let j = 0, c = 1 + Math.floor(rand() * 3); j < c; j++) w += SYLLABLES[Math.floor(rand() * SYLLABLES.length)];
    out.push(w);
  }
  return out.join(' ');
}
function makePages(count: number, size: number, seed = 1): string[] {
  const rand = rng(seed);
  return Array.from({ length: count }, () => words(rand, Math.ceil(size / 4)).slice(0, size));
}
function targetFor(pages: string[], pageIndex: number, start: number, end: number): AnchorTarget {
  return { pageIndex, start, end, quote: createQuoteSelector(pages[pageIndex]!, start, end) };
}

describe('newAnchorId', () => {
  test('6 chars a-z0-9, default and injected random', () => {
    for (let i = 0; i < 50; i++) expect(newAnchorId()).toMatch(/^[a-z0-9]{6}$/);
    expect(newAnchorId(() => 0)).toBe('aaaaaa');
    expect(newAnchorId(() => 0.999999)).toBe('999999');
    expect(newAnchorId(rng(7))).toMatch(/^[a-z0-9]{6}$/);
  });
});

describe('createQuoteSelector', () => {
  const page = 'abcdefghijklmnopqrstuvwxyz';
  test('default context 32 clamps at both page bounds', () => {
    expect(createQuoteSelector(page, 0, 3)).toEqual({ exact: 'abc', prefix: '', suffix: 'defghijklmnopqrstuvwxyz' });
    expect(createQuoteSelector(page, 23, 26)).toEqual({ exact: 'xyz', prefix: 'abcdefghijklmnopqrstuvw', suffix: '' });
  });
  test('custom context', () => {
    expect(createQuoteSelector(page, 10, 12, 3)).toEqual({ exact: 'kl', prefix: 'hij', suffix: 'mno' });
  });
  test('context of 32 on long text', () => {
    const long = 'x'.repeat(100) + 'TARGET' + 'y'.repeat(100);
    const q = createQuoteSelector(long, 100, 106);
    expect(q.prefix).toHaveLength(32);
    expect(q.suffix).toHaveLength(32);
  });
  test('out-of-range offsets are clamped', () => {
    expect(createQuoteSelector('abc', -5, 99)).toEqual({ exact: 'abc', prefix: '', suffix: '' });
  });
});

describe('approx primitives', () => {
  test('levenshtein', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });

  // brute force: min edit distance of the pattern to any substring ending at each position
  function bruteEnds(text: string, pat: string): number[] {
    const m = pat.length;
    let col = Array.from({ length: m + 1 }, (_, i) => i);
    const out: number[] = [];
    for (let j = 0; j < text.length; j++) {
      const next = [0];
      for (let i = 1; i <= m; i++) {
        next[i] = Math.min(col[i - 1]! + (pat[i - 1] === text[j] ? 0 : 1), col[i]! + 1, next[i - 1]! + 1);
      }
      out.push(next[m]!);
      col = next;
    }
    return out;
  }

  test.each([5, 20, 31, 32, 33, 70, 130])('searchApprox agrees with brute force (pattern length %i)', (m) => {
    const rand = rng(m);
    const alpha = 'abcd';
    const rs = (n: number) => Array.from({ length: n }, () => alpha[Math.floor(rand() * 4)]).join('');
    const pat = rs(m);
    const mutated = pat.split('').map((c) => (rand() < 0.1 ? alpha[Math.floor(rand() * 4)] : c)).join('');
    const text = rs(60) + mutated.slice(0, m - 2) + mutated.slice(m - 1) + rs(60);
    const k = Math.floor(m * 0.2);
    const truth = bruteEnds(text, pat);
    const hits = searchApprox(text, compilePattern(pat), k);
    const best = Math.min(...truth);
    expect(best).toBeLessThanOrEqual(k);
    for (const h of hits) expect(truth[h.end - 1]).toBe(h.distance);
    expect(Math.min(...hits.map((h) => h.distance))).toBe(best);
    const h = hits.find((x) => x.distance === best)!;
    const a = alignBest(text, Math.max(0, h.end - m - k), Math.min(text.length, h.end + k), pat);
    expect(a.distance).toBe(best);
    expect(levenshtein(text.slice(a.start, a.end), pat)).toBe(best);
  });
});

describe('resolveAnchor', () => {
  const pages = makePages(12, 1500, 3);

  test('position', () => {
    const t = targetFor(pages, 4, 300, 380);
    expect(resolveAnchor(t, pages)).toEqual({ pageIndex: 4, start: 300, end: 380, method: 'position', score: 1 });
  });

  test('text shifted on the same page -> nearby', () => {
    const t = targetFor(pages, 4, 300, 380);
    const shifted = [...pages];
    shifted[4] = 'A NEW HEADER LINE\n' + pages[4];
    expect(resolveAnchor(t, shifted)).toEqual({ pageIndex: 4, start: 318, end: 398, method: 'nearby', score: 0.9 });
  });

  test('moved to an adjacent page -> nearby on that page', () => {
    const t = targetFor(pages, 4, 300, 380);
    const edited = [...pages];
    edited[5] = pages[4]!;
    edited[4] = 'unrelated filler text';
    expect(resolveAnchor(t, edited)).toMatchObject({ pageIndex: 5, start: 300, end: 380, method: 'nearby' });
  });

  test('two pages away is still nearby, three is only fuzzy', () => {
    const t = targetFor(pages, 6, 100, 160);
    const moved2 = pages.map((p, i) => (i === 8 ? pages[6]! : i === 6 ? 'x' : p));
    expect(resolveAnchor(t, moved2)).toMatchObject({ pageIndex: 8, method: 'nearby' });
    const moved3 = pages.map((p, i) => (i === 9 ? pages[6]! : i === 6 ? 'x' : p));
    expect(resolveAnchor(t, moved3)).toMatchObject({ pageIndex: 9, method: 'fuzzy' });
  });

  test('duplicate quote on a page is disambiguated by prefix/suffix', () => {
    const quote = 'the very same sentence appears twice';
    const page = `Alpha intro. Before one: ${quote} after one and more. ${'filler '.repeat(20)}Before two: ${quote} after two end.`;
    const second = page.lastIndexOf(quote);
    const t = targetFor([page], 0, second, second + quote.length);
    const changed = ['HEADER ' + page]; // stored offsets are stale, so step 1 fails
    const r = resolveAnchor(t, changed)!;
    expect(r.method).toBe('nearby');
    expect(r.start).toBe(second + 7);
    const first = page.indexOf(quote);
    const t1 = targetFor([page], 0, first, first + quote.length);
    expect(resolveAnchor(t1, changed)!.start).toBe(first + 7);
  });

  test('whitespace changes -> fuzzy, offsets map back to the ORIGINAL text', () => {
    const quote = 'bor ex ul tra nim ka lo mi ten sor vap dun';
    const page = `lead in text here. ${quote}. tail out text.`;
    const t = targetFor([page], 0, 19, 19 + quote.length);
    const reflowed = 'lead in\ntext   here.\n' + quote.replace(/ /g, (_m, i: number) => (i % 2 ? '\n' : '  ')) + '. tail out text.';
    const r = resolveAnchor(t, [reflowed])!;
    expect(r.method).toBe('fuzzy');
    expect(r.score).toBeGreaterThan(0.8);
    expect(r.score).toBeLessThan(0.9);
    expect(reflowed.slice(r.start, r.end).replace(/\s+/g, ' ')).toBe(quote);
  });

  test('OCR-like noise (~8% of chars changed) is found on another page', () => {
    const rand = rng(99);
    const t = targetFor(pages, 2, 400, 600); // 200 chars
    const exact = pages[2]!.slice(400, 600);
    let noisy = '';
    let changed = 0;
    for (const ch of exact) {
      if (rand() < 0.08 && ch !== ' ') {
        noisy += 'Il1|0O'[Math.floor(rand() * 6)];
        changed++;
      } else noisy += ch;
    }
    expect(changed).toBeGreaterThan(5);
    const doc = [...pages];
    doc[10] = pages[10]!.slice(0, 500) + '  ' + noisy.replace(/ /g, '  ') + '\n' + pages[10]!.slice(500);
    doc[2] = 'page two was rewritten entirely';
    const r = resolveAnchor(t, doc)!;
    expect(r).not.toBeNull();
    expect(r.method).toBe('fuzzy');
    expect(r.pageIndex).toBe(10);
    expect(r.start).toBeGreaterThanOrEqual(498);
    expect(r.start).toBeLessThanOrEqual(504);
    expect(r.score).toBeGreaterThan(0);
    expect(r.score).toBeLessThan(0.9);
  });

  test('fuzzy duplicates are disambiguated by context', () => {
    const base = 'one two three four five six seven eight nine ten eleven twelve';
    const noisy = 'one tvo three four fivc six seven eight nine ten elevcn twelve';
    const pageA = `AAAA prefix-A ${noisy} suffix-A ZZZ`;
    const pageB = `BBBB prefix-B ${noisy} suffix-B ZZZ`;
    const t: AnchorTarget = {
      pageIndex: 0, start: 0, end: 1,
      quote: { exact: base, prefix: 'BBBB prefix-B ', suffix: ' suffix-B ZZZ' },
    };
    const r = resolveAnchor(t, [pageA, pageB])!;
    expect(r.method).toBe('fuzzy');
    expect(r.pageIndex).toBe(1);
  });

  test('orphan returns null', () => {
    const t = targetFor(pages, 3, 100, 260);
    expect(resolveAnchor(t, makePages(12, 1500, 12345))).toBeNull();
    expect(resolveAnchor(t, [])).toBeNull();
    expect(resolveAnchor({ ...t, quote: { exact: '', prefix: '', suffix: '' } }, pages)).toBeNull();
  });

  test('quote corrupted beyond 15% is orphaned', () => {
    const quote = 'abcdefghijklmnopqrst'.repeat(5);
    const mangled = quote.split('').map((c, i) => (i % 4 === 0 ? '#' : c)).join('');
    const t: AnchorTarget = { pageIndex: 0, start: 0, end: quote.length, quote: { exact: quote, prefix: '', suffix: '' } };
    expect(resolveAnchor(t, ['zzz ' + mangled + ' zzz'])).toBeNull();
  });

  test('out-of-range pageIndex does not throw', () => {
    const t: AnchorTarget = { pageIndex: 99, start: 0, end: 5, quote: { exact: pages[1]!.slice(10, 40), prefix: '', suffix: '' } };
    expect(resolveAnchor(t, pages)).toMatchObject({ pageIndex: 1, method: 'fuzzy' });
  });

  test('Bangla text resolves exactly and with noise', () => {
    const quote = 'আমার সোনার বাংলা আমি তোমায় ভালোবাসি';
    const page = `ভূমিকা। ${quote} । সমাপ্ত।`;
    const t = targetFor([page], 0, 8, 8 + quote.length);
    expect(resolveAnchor(t, [page])!.method).toBe('position');
    const noisy = page.replace('সোনার', 'সোনা র').replace('ভালোবাসি', 'ভালবাসি');
    expect(resolveAnchor(t, [noisy])!.method).toBe('fuzzy');
  });

  test('perf: 200-char quote over 400 pages of ~2500 chars', () => {
    const big = makePages(400, 2500, 5);
    const t = targetFor(big, 200, 1000, 1200);
    const orphanTarget: AnchorTarget = { ...t, quote: { exact: words(rng(777), 60).slice(0, 200), prefix: '', suffix: '' } };

    const noisy = [...big];
    noisy[321] = big[200]!.slice(0, 1000) + big[200]!.slice(1000, 1200).replace(/[a-z]/g, (c, i: number) => (i % 14 === 3 ? '#' : c)) + big[200]!.slice(1200);
    noisy[200] = '';
    resolveAnchor(t, noisy); // warm up the JIT

    let t0 = performance.now();
    const found = resolveAnchor(t, noisy);
    const foundMs = performance.now() - t0;
    t0 = performance.now();
    const orphan = resolveAnchor(orphanTarget, big);
    const orphanMs = performance.now() - t0;
    console.log(`fuzzy perf: found ${foundMs.toFixed(1)} ms, orphan ${orphanMs.toFixed(1)} ms`);
    expect(found).toMatchObject({ pageIndex: 321, method: 'fuzzy' });
    expect(orphan).toBeNull();
    expect(foundMs).toBeLessThan(500);
    expect(orphanMs).toBeLessThan(500);
  });
});
