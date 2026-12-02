import { expect, test } from 'bun:test';
import { formatCitationLabel } from '../src/index';

test('single author with page label and paragraph', () => {
  expect(formatCitationLabel({ authors: ['Daniel Kahneman'], year: 2011, pageLabel: '142', paragraph: 3 })).toBe('Kahneman 2011, p. 142, ¶3');
});
test('two and three authors', () => {
  expect(formatCitationLabel({ authors: ['Amos Tversky', 'Daniel Kahneman'], year: 1974 })).toBe('Tversky & Kahneman 1974');
  expect(formatCitationLabel({ authors: ['A One', 'B Two', 'C Three'], year: 2000 })).toBe('One et al. 2000');
});
test('locator wins over page label; missing parts are skipped', () => {
  expect(formatCitationLabel({ authors: ['X Y'], pageLabel: '9', locator: { label: 'pp', value: '3-5' } })).toBe('Y, pp. 3-5');
  expect(formatCitationLabel({ authors: [], year: null })).toBe('');
  expect(formatCitationLabel({ authors: ['Rabindranath Tagore'], year: null, paragraph: 2 })).toBe('Tagore, ¶2');
});
