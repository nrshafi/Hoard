import type { Visibility } from './permissions';

export type NoteType = 'note' | 'post' | 'journal';
export interface Frontmatter {
  title?: string;
  type?: NoteType;
  visibility?: Visibility;
  tags?: string[];
  aliases?: string[];
  /** user email; indexer maps to a user id, default = the archive owner */
  owner?: string;
  /** ISO date, used by journal/posts */
  date?: string;
  [key: string]: unknown;
}
