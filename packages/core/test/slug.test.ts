import { expect, test } from 'bun:test';
import { slugify } from '../src/index';

test('latin', () => expect(slugify('Heuristics and Biases!')).toBe('heuristics-and-biases'));
test('bangla keeps combining marks', () => expect(slugify('রবীন্দ্রনাথ ঠাকুর')).toBe('রবীন্দ্রনাথ-ঠাকুর'));
test('collapses and trims', () => expect(slugify('  --A  /  B__c-- ')).toBe('a-b-c'));
test('digits', () => expect(slugify('Chapter 12: Q&A')).toBe('chapter-12-q-a'));
test('empty', () => expect(slugify('!!!')).toBe(''));
