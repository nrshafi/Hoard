export interface TextQuoteSelector {
  exact: string;
  prefix: string;
  suffix: string;
}
export interface AnchorTarget {
  pageIndex: number;
  start: number;
  end: number;
  quote: TextQuoteSelector;
}
export type ResolveMethod = 'position' | 'nearby' | 'fuzzy';
export interface ResolvedAnchor {
  pageIndex: number;
  start: number;
  end: number;
  method: ResolveMethod;
  score: number;
}
