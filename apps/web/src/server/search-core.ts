/** Server-only helpers for ./search.ts. Never import from client code (pulls in server-only packages). */
import { createServerFn } from '@tanstack/react-start';
import { canView,type Visibility } from '@hoard/core';
import {
inArray,
schema,
searchNotes,
searchPages,
snippetToHtml,
} from '@hoard/db';
import { z } from 'zod';
import { getServerContext,requireViewer } from './context';

export interface NoteSearchResult {
  id: string;
  slug: string;
  title: string;
  type: string;
  visibility: Visibility;
  tags: string[];
  mtime: number;
  snippetHtml: string;
}

export interface PageSearchHitItem {
  pageIndex: number;
  pageLabel: string | null;
  snippetHtml: string;
}

export interface EditionSearchGroup {
  editionId: string;
  editionLabel: string | null;
  workId: string;
  citekey: string;
  workTitle: string;
  hits: PageSearchHitItem[];
}

export interface SearchAllResult {
  notes: NoteSearchResult[];
  editions: EditionSearchGroup[];
  totalNotes: number;
  totalPages: number;
}

export const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/** Escape raw FTS snippet text first, then convert `\u0001` / `\u0002` markers into `<mark>` tags. */
export function formatSearchSnippet(rawSnippet: string): string {
  return snippetToHtml(escapeHtml(rawSnippet));
}
