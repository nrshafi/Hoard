import { describe, expect, test } from 'bun:test';
import { formatCiteKey, parseCitations } from '../src/index';

const one = (s: string) => parseCitations(s)[0]!;

describe('parseCitations', () => {
  test('simple key with offsets', () => {
    const text = 'As shown [@kahneman2011] here.';
    const [g] = parseCitations(text);
    expect(g).toEqual({ raw: '[@kahneman2011]', start: 9, end: 24, items: [{ citekey: 'kahneman2011' }] });
    expect(text.slice(g!.start, g!.end)).toBe('[@kahneman2011]');
  });

  test('locator p.', () => {
    expect(one('[@k, p. 142]').items).toEqual([{ citekey: 'k', locator: { label: 'p', value: '142' } }]);
  });

  test('anchor id', () => {
    expect(one('[@kahneman2011#a7f3k2]').items).toEqual([{ citekey: 'kahneman2011', anchorId: 'a7f3k2' }]);
  });

  test('anchor id must be exactly 6 [a-z0-9]', () => {
    expect(parseCitations('[@k#abc12]')).toEqual([]);
    expect(parseCitations('[@k#abc1234]')).toEqual([]);
    expect(parseCitations('[@k#ABC123]')).toEqual([]);
  });

  test('prefix, multiple items, ranges', () => {
    const g = one('[see @a2001, pp. 3-5; @b1999]');
    expect(g.items).toEqual([
      { citekey: 'a2001', prefix: 'see', locator: { label: 'pp', value: '3-5' } },
      { citekey: 'b1999' },
    ]);
  });

  test('all locator labels and long-form aliases', () => {
    const cases: [string, string, string][] = [
      ['[@k, chap. 4]', 'chap', '4'],
      ['[@k, sec. 2.1]', 'sec', '2.1'],
      ['[@k, para. 7]', 'para', '7'],
      ['[@k, page 12]', 'p', '12'],
      ['[@k, pages 12-14]', 'pp', '12-14'],
      ['[@k, p. xiv]', 'p', 'xiv'],
    ];
    for (const [src, label, value] of cases) expect(one(src).items[0]!.locator).toEqual({ label: label as never, value });
  });

  test('suffix text after locator and without locator', () => {
    expect(one('[@k, p. 4, emphasis added]').items[0]).toEqual({
      citekey: 'k', locator: { label: 'p', value: '4' }, suffix: 'emphasis added',
    });
    expect(one('[@k, and others]').items[0]).toEqual({ citekey: 'k', suffix: 'and others' });
  });

  test('anchor + locator + prefix together', () => {
    expect(one('[compare @k#abc123, p. 9]').items[0]).toEqual({
      citekey: 'k', anchorId: 'abc123', prefix: 'compare', locator: { label: 'p', value: '9' },
    });
  });

  test('keys with : . - / inside, trailing punctuation excluded', () => {
    expect(one('[@doi:10.1000/xyz-1]').items[0]!.citekey).toBe('doi:10.1000/xyz-1');
    expect(one('[@a.b-c_d/e]').items[0]!.citekey).toBe('a.b-c_d/e');
    expect(one('[@key.]').items[0]!.citekey).toBe('key');
    expect(one('[@key-, p. 1]').items[0]!.citekey).toBe('key');
    expect(one('[@_priv]').items[0]!.citekey).toBe('_priv');
  });

  test('unicode keys', () => {
    expect(one('[@রবীন্দ্র1910]').items[0]!.citekey).toBe('রবীন্দ্র1910');
  });

  test('non-citations', () => {
    expect(parseCitations('mail me at a@b.com')).toEqual([]);
    expect(parseCitations('[a@b.com]')).toEqual([]);
    expect(parseCitations('[@]')).toEqual([]);
    expect(parseCitations('[^1] footnote')).toEqual([]);
    expect(parseCitations('[foo](@bar)')).toEqual([]);
    expect(parseCitations('[foo @bar](http://x)')).toEqual([]);
    expect(parseCitations('[[@a]]')).toEqual([]);
    expect(parseCitations('[see this; @a]')).toEqual([]);
    expect(parseCitations('@bare is not bracketed')).toEqual([]);
    expect(parseCitations('[@a')).toEqual([]);
  });

  test('several groups keep their own offsets', () => {
    const text = '[@a] and [@b#abcdef]';
    const gs = parseCitations(text);
    expect(gs.map((g) => text.slice(g.start, g.end))).toEqual(['[@a]', '[@b#abcdef]']);
  });
});

test('formatCiteKey', () => {
  expect(formatCiteKey({ citekey: 'k' })).toBe('[@k]');
  expect(formatCiteKey({ citekey: 'k', anchorId: 'a7f3k2' })).toBe('[@k#a7f3k2]');
});
