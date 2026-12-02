import { describe, expect, test } from 'bun:test';
import { joinTextItems, paragraphNumber, type TextItemLike } from '../src/index';

const item = (str: string, y: number, extra: Partial<TextItemLike> = {}): TextItemLike => ({
  str, transform: [10, 0, 0, 10, 72, y], height: 10, ...extra,
});

describe('joinTextItems', () => {
  test('concatenates and records offsets 1:1', () => {
    const { text, itemOffsets } = joinTextItems([{ str: 'Hello ' }, { str: 'world' }, { str: '!', hasEOL: true }, { str: 'Next' }]);
    expect(text).toBe('Hello world!\nNext');
    expect(itemOffsets).toEqual([0, 6, 11, 13]);
  });

  test('normalises nothing: whitespace is kept', () => {
    expect(joinTextItems([{ str: '  a  ' }, { str: ' b' }]).text).toBe('  a   b');
  });

  test('empty item with hasEOL still emits a newline', () => {
    const { text, itemOffsets } = joinTextItems([{ str: 'a', hasEOL: true }, { str: '', hasEOL: true }, { str: 'b' }]);
    expect(text).toBe('a\n\nb');
    expect(itemOffsets).toEqual([0, 2, 3]);
  });

  test('normal line spacing stays a single newline', () => {
    const { text } = joinTextItems([item('one', 700, { hasEOL: true }), item('two', 688, { hasEOL: true }), item('three', 676)]);
    expect(text).toBe('one\ntwo\nthree');
  });

  test('a gap above 1.5x the line height becomes a paragraph break', () => {
    const items = [item('one', 700, { hasEOL: true }), item('two', 680, { hasEOL: true }), item('three', 660)];
    expect(joinTextItems(items).text).toBe('one\n\ntwo\n\nthree');
  });

  test('a gap of exactly 1.5x is not a paragraph break', () => {
    expect(joinTextItems([item('a', 700, { hasEOL: true }), item('b', 685)]).text).toBe('a\nb');
  });

  test('offset of the first item of a new paragraph points after the extra newline', () => {
    const { text, itemOffsets } = joinTextItems([item('ab', 700, { hasEOL: true }), item('cd', 650)]);
    expect(text).toBe('ab\n\ncd');
    expect(itemOffsets).toEqual([0, 4]);
  });

  test('height falls back to the transform scale; no double blank line', () => {
    const items: TextItemLike[] = [
      { str: 'a', hasEOL: true, transform: [10, 0, 0, 10, 0, 700] },
      { str: '', hasEOL: true, transform: [10, 0, 0, 10, 0, 690] },
      { str: 'b', transform: [10, 0, 0, 10, 0, 650] },
    ];
    expect(joinTextItems(items).text).toBe('a\n\nb');
  });
});

describe('paragraphNumber', () => {
  const text = 'first para\nstill first\n\nsecond\n  \nthird';
  test('1-based', () => {
    expect(paragraphNumber(text, 0)).toBe(1);
    expect(paragraphNumber(text, text.indexOf('still'))).toBe(1);
    expect(paragraphNumber(text, text.indexOf('second'))).toBe(2);
    expect(paragraphNumber(text, text.indexOf('third'))).toBe(3);
  });
  test('leading blank lines do not make a paragraph', () => {
    expect(paragraphNumber('\n\nabc\n\ndef', 3)).toBe(1);
  });
});
