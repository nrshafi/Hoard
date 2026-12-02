import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Visibility } from '@hoard/core';
import { notes } from './notes.ts';

export type PersonRole = 'author' | 'translator' | 'editor';
export interface AnchorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameVariants: text('name_variants', { mode: 'json' }).$type<string[]>().notNull().default([]),
  notePath: text('note_path'),
  wikidataId: text('wikidata_id'),
  createdAt: integer('created_at').notNull(),
});

export const works = sqliteTable('works', {
  id: text('id').primaryKey(),
  citekey: text('citekey').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  year: integer('year'),
  language: text('language'),
  notePath: text('note_path'),
  createdAt: integer('created_at').notNull(),
});

export const workPeople = sqliteTable(
  'work_people',
  {
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    role: text('role').$type<PersonRole>().notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.workId, t.personId, t.role] }), index('work_people_person_idx').on(t.personId)],
);

export const editions = sqliteTable(
  'editions',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    label: text('label'),
    isbn: text('isbn'),
    publisher: text('publisher'),
    language: text('language'),
    /** Library-relative path, forward slashes. */
    filePath: text('file_path').notNull(),
    fileHash: text('file_hash'),
    fileSize: integer('file_size'),
    mime: text('mime'),
    pageCount: integer('page_count'),
    pageLabels: text('page_labels', { mode: 'json' }).$type<(string | null)[] | null>(),
    ownerId: text('owner_id').notNull(),
    visibility: text('visibility').$type<Visibility>().notNull().default('private'),
    sharedWith: text('shared_with', { mode: 'json' }).$type<string[]>().notNull().default([]),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('editions_work_idx').on(t.workId)],
);

export const editionPages = sqliteTable(
  'edition_pages',
  {
    editionId: text('edition_id')
      .notNull()
      .references(() => editions.id, { onDelete: 'cascade' }),
    pageIndex: integer('page_index').notNull(),
    /** Output of joinTextItems(). */
    text: text('text').notNull(),
  },
  (t) => [primaryKey({ columns: [t.editionId, t.pageIndex] })],
);

export const anchors = sqliteTable(
  'anchors',
  {
    /** 6-char short id [a-z0-9]. */
    id: text('id').primaryKey(),
    editionId: text('edition_id')
      .notNull()
      .references(() => editions.id, { onDelete: 'cascade' }),
    pageIndex: integer('page_index').notNull(),
    pageLabel: text('page_label'),
    start: integer('start').notNull(),
    end: integer('end').notNull(),
    exact: text('exact').notNull(),
    prefix: text('prefix').notNull().default(''),
    suffix: text('suffix').notNull().default(''),
    paragraph: integer('paragraph'),
    /** Page-relative 0..1 boxes. */
    rects: text('rects', { mode: 'json' }).$type<AnchorRect[]>().notNull().default([]),
    status: text('status').$type<'ok' | 'orphaned'>().notNull().default('ok'),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('anchors_edition_idx').on(t.editionId, t.pageIndex)],
);

export const citations = sqliteTable(
  'citations',
  {
    id: text('id').primaryKey(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    citekey: text('citekey').notNull(),
    workId: text('work_id'),
    editionId: text('edition_id'),
    anchorId: text('anchor_id'),
    locator: text('locator', { mode: 'json' }).$type<{ label: string; value: string } | null>(),
    raw: text('raw').notNull().default(''),
  },
  (t) => [
    index('citations_note_idx').on(t.noteId),
    index('citations_work_idx').on(t.workId),
    index('citations_anchor_idx').on(t.anchorId),
    index('citations_citekey_idx').on(t.citekey),
  ],
);

export const readingPositions = sqliteTable(
  'reading_positions',
  {
    userId: text('user_id').notNull(),
    editionId: text('edition_id')
      .notNull()
      .references(() => editions.id, { onDelete: 'cascade' }),
    pageIndex: integer('page_index').notNull(),
    scroll: real('scroll').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.editionId] })],
);
