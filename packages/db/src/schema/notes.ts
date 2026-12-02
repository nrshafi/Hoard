import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Visibility } from '@hoard/core';

export const notes = sqliteTable(
  'notes',
  {
    id: text('id').primaryKey(),
    /** Vault-relative, forward slashes, e.g. `notes/heuristics.md`. */
    path: text('path').notNull().unique(),
    /** Path without `.md`. */
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    type: text('type').notNull().default('note'),
    visibility: text('visibility').$type<Visibility>().notNull().default('private'),
    ownerId: text('owner_id').notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    aliases: text('aliases', { mode: 'json' }).$type<string[]>().notNull().default([]),
    frontmatter: text('frontmatter', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
    /** sha256 hex of the file bytes. */
    hash: text('hash').notNull(),
    html: text('html').notNull().default(''),
    text: text('text').notNull().default(''),
    mtime: integer('mtime').notNull(),
    indexedAt: integer('indexed_at').notNull(),
  },
  (t) => [index('notes_slug_idx').on(t.slug), index('notes_type_idx').on(t.type)],
);

export const noteLinks = sqliteTable(
  'note_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceId: text('source_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    target: text('target').notNull(),
    heading: text('heading'),
    targetId: text('target_id').references(() => notes.id, { onDelete: 'set null' }),
    embed: integer('embed', { mode: 'boolean' }).notNull().default(false),
    /**
     * Embeds only: the vault-relative path of the non-markdown file this link points at, resolved at index time
     * (exact path first, then a unique basename match). Null when it did not resolve or was ambiguous.
     */
    resolvedPath: text('resolved_path'),
  },
  (t) => [index('note_links_source_idx').on(t.sourceId), index('note_links_target_id_idx').on(t.targetId), index('note_links_resolved_path_idx').on(t.resolvedPath)],
);
