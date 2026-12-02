import type { TextQuoteSelector } from './types';

export function createQuoteSelector(pageText: string, start: number, end: number, context = 32): TextQuoteSelector {
  const s = Math.max(0, Math.min(start, pageText.length));
  const e = Math.max(s, Math.min(end, pageText.length));
  return {
    exact: pageText.slice(s, e),
    prefix: pageText.slice(Math.max(0, s - context), s),
    suffix: pageText.slice(e, e + context),
  };
}
