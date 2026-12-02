import type { ResolvedAnchor, TextQuoteSelector } from "@hoard/core";

export interface ReaderAnchor {
  id: string;
  pageIndex: number;
  start: number;
  end: number;
  citedBy: { title: string; href: string }[];
  /** The passage could not be found in the file when last checked. Shown in a distinct style (owner only). */
  orphaned?: boolean;
}

export interface CiteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CiteSelectionPayload {
  pageIndex: number;
  start: number;
  end: number;
  quote: TextQuoteSelector;
  rects: CiteRect[];
  paragraph: number;
}

export interface ReaderProps {
  fileUrl: string; // /f/edition/<id>
  initialPage?: number;
  focusAnchor?: {
    pageIndex: number;
    start: number;
    end: number;
    quote: TextQuoteSelector;
  } | null;
  anchors: ReaderAnchor[]; // margin markers
  pageLabels?: (string | null)[] | null;
  onCite(sel: CiteSelectionPayload): Promise<string>; // returns citekey text to copy
  onPositionChange?(pageIndex: number, scroll: number): void;
  onAnchorResolved?(id: string, result: ResolvedAnchor | null): void;
}

export interface PageDimensions {
  width: number;
  height: number;
}

export interface SearchMatch {
  pageIndex: number;
  start: number;
  end: number;
}

export interface ActiveHighlight {
  pageIndex: number;
  start: number;
  end: number;
  flashKey: number;
}

export interface PendingSelection {
  pageIndex: number;
  start: number;
  end: number;
  rects: CiteRect[];
  spansMultiplePages: boolean;
  anchorRect: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
}
