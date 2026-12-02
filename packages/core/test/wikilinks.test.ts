import { describe, expect, test } from 'bun:test';
import { parseWikilinks } from '../src/index';

describe('parseWikilinks', () => {
  test('plain link with exact positions', () => {
    const text = 'see [[Thinking Fast]] now';
    expect(parseWikilinks(text)).toEqual([
      { raw: '[[Thinking Fast]]', target: 'Thinking Fast', embed: false, start: 4, end: 21 },
    ]);
    expect(text.slice(4, 21)).toBe('[[Thinking Fast]]');
  });

  test('heading, alias, heading+alias', () => {
    const [a, b, c] = parseWikilinks('[[T#H]] [[T|A]] [[T#H|A]]');
    expect(a).toMatchObject({ target: 'T', heading: 'H' });
    expect(b).toMatchObject({ target: 'T', alias: 'A' });
    expect(c).toMatchObject({ target: 'T', heading: 'H', alias: 'A', start: 16, end: 25 });
  });

  test('embed includes the bang in the span', () => {
    const text = 'a ![[x.png]] b';
    const [l] = parseWikilinks(text);
    expect(l).toMatchObject({ target: 'x.png', embed: true, start: 2, end: 12, raw: '![[x.png]]' });
  });

  test('unterminated and nested brackets are ignored', () => {
    expect(parseWikilinks('[[open and never closed')).toEqual([]);
    expect(parseWikilinks('[[a [[b]]')).toMatchObject([{ target: 'b', start: 4 }]);
    expect(parseWikilinks('[[ ]] [[]] [[a\nb]]')).toEqual([]);
    expect(parseWikilinks('[single] [[x]')).toEqual([]);
  });

  test('Bangla targets and aliases', () => {
    const [l] = parseWikilinks('দেখুন [[রবীন্দ্রনাথ ঠাকুর|কবিগুরু]]।');
    expect(l).toMatchObject({ target: 'রবীন্দ্রনাথ ঠাকুর', alias: 'কবিগুরু', start: 6 });
  });

  test('same-note heading link', () => {
    expect(parseWikilinks('[[#Intro]]')).toMatchObject([{ target: '', heading: 'Intro' }]);
  });
});
