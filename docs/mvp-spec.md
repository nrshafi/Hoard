# Hoard MVP spec

Source plan: `personal-archive-wiki-plan.md` (repo root). This spec cuts that plan down to an MVP and fixes the
interfaces between packages so several agents can build in parallel. If this spec and the plan disagree, this spec wins.

## MVP scope

In scope (plan phases 1 to 3, minus hardware and deployment):

1. Bun workspace monorepo with the package layout below.
2. Accounts: Better Auth email + password, no public signup, owner created by CLI, invite links for members, roles
   `owner` and `member`, groups (`family`, `friends`). `canView()` on every server function and file route.
3. Vault wiki: markdown files on disk are the source of truth. Indexer (one-shot and watch mode) writes notes, links,
   citations and an FTS5 index to SQLite, plus the rendered HTML. Note view with backlinks, CodeMirror 6 editor with
   `[[` and `[@` autocomplete, save with hash-based conflict copies, full-text search, blog index (`type: post`).
4. Library: person, work, edition, anchor, citation. CLI import of a PDF as an edition. Book (work) pages and author
   (person) pages that list editions, anchors and every note that cites them.
5. PDF reader on `pdfjs-dist` with text layer, select passage, **Cite** (creates an anchor and copies
   `[@citekey#anchorid]`), open at `?a=<anchorid>` (scroll + flash highlight), margin markers linking back to citing
   notes, saved reading position, dark mode.
6. Seed script: sample vault notes, generated sample PDFs, sample works/people, an owner account.

Out of scope for the MVP (keep the seams, write no code): media engine, OCR and Bijoy detection, Google Takeout,
Cloudflare deploy (D1/R2 adapters), passkeys/TOTP, EPUB, git auto-commit of the vault, Open Library/Wikidata lookup.

## Runtime and layout

- Bun 1.4, TypeScript ~5.9, ESM everywhere. Workspace packages export TypeScript source (`"exports": {".": "./src/index.ts"}`).
  No build step for packages.
- `packages/core` must stay runtime-agnostic: no `bun:*`, no `node:*`, no DOM-only APIs. It will also run on Cloudflare Workers later.
- `bun:sqlite`, `Bun.file` and filesystem code live only in `packages/db`, `packages/storage`, `packages/auth`, `apps/worker`
  and server-only code in `apps/web`.
- The web app runs under the Bun runtime (`bun --bun vite dev`), so `bun:sqlite` works in server functions.
- Tests: `bun test`, files named `*.test.ts` next to the code or under `test/`.

```
apps/web            TanStack Start app (routes, UI, server functions, /f file route)
apps/worker         CLI: index vault, watch vault, import PDF, create owner, seed
packages/core       domain types, canView(), citekey parser, wikilink parser, anchor create/resolve
packages/markdown   unified/remark/rehype pipeline: parseNote(), renderNote()
packages/db         Drizzle schema, migrations, createDb(), FTS5 helpers, query helpers
packages/storage    data-dir config, BlobStore interface, LocalFsStore
packages/auth       Better Auth instance factory, invite helpers, session -> Viewer
packages/reader     React PDF reader component on pdfjs-dist (browser only)
```

### Data directory

`HOARD_DATA_DIR` (default `./data` relative to the repo root; resolve it from the repo root, not the cwd of a sub-package):

```
data/vault/                 markdown notes (notes/, people/, works/, journal/, posts/)
data/library/books/<author>/<title>/<file>.pdf
data/db/hoard.sqlite
data/derived/               rebuildable (unused in MVP except maybe extracted text cache)
```

`@hoard/storage` exports `getPaths(env = process.env): { root, vault, library, db, derived }`.

## Contracts

These signatures are fixed. Implementers may add exports but must not change these without updating this file.

### `@hoard/core`

```ts
// permissions
export type Visibility = 'private' | 'family' | 'friends' | 'users';
export type Role = 'owner' | 'member';
export type GroupName = 'family' | 'friends';
export interface Viewer { id: string; role: Role; groups: GroupName[]; name: string }
export interface Ownable { ownerId: string; visibility: Visibility; sharedWith?: string[] }
export function canView(viewer: Viewer | null, item: Ownable): boolean;
export function canEdit(viewer: Viewer | null, item: Ownable): boolean;
```

Rules for `canView`: `null` viewer → false. `viewer.role === 'owner'` → true (the archive owner sees everything).
`item.ownerId === viewer.id` → true. `item.sharedWith?.includes(viewer.id)` → true. Otherwise by visibility:
`private` → false, `users` → true, `family` → `viewer.groups` includes `'family'`, `friends` → includes `'friends'`.
`canEdit`: role `owner`, or `item.ownerId === viewer.id`.

```ts
// frontmatter
export type NoteType = 'note' | 'post' | 'journal';
export interface Frontmatter {
  title?: string; type?: NoteType; visibility?: Visibility; tags?: string[]; aliases?: string[];
  owner?: string;      // user email; indexer maps to a user id, default = the archive owner
  date?: string;       // ISO date, used by journal/posts
  [key: string]: unknown;
}

// wikilinks: [[Target]], [[Target#Heading]], [[Target|Alias]], [[Target#Heading|Alias]], ![[file.png]]
export interface WikiLink { raw: string; target: string; heading?: string; alias?: string; embed: boolean; start: number; end: number }
export function parseWikilinks(text: string): WikiLink[];
export function slugify(s: string): string;          // lowercase, unicode letters kept (Bangla must survive), spaces -> '-'

// citations (Pandoc syntax)
// [@kahneman2011]  [@kahneman2011, p. 142]  [@kahneman2011#a7f3k2]  [see @a2001, pp. 3-5; @b1999]
export interface Locator { label: 'p' | 'pp' | 'chap' | 'sec' | 'para'; value: string }
export interface CiteItem { citekey: string; anchorId?: string; locator?: Locator; prefix?: string; suffix?: string }
export interface CiteGroup { raw: string; start: number; end: number; items: CiteItem[] }
export function parseCitations(text: string): CiteGroup[];
export function formatCiteKey(item: Pick<CiteItem, 'citekey' | 'anchorId'>): string; // "[@key#id]" or "[@key]"
// citekey grammar: starts with a letter, digit or '_', then [\p{L}\p{N}_:.\-/]*, must not end with punctuation.
// anchor id: '#' followed by exactly 6 chars [a-z0-9]. Email addresses like a@b.com outside brackets are NOT citations.

// anchors (W3C TextQuoteSelector model)
export interface TextQuoteSelector { exact: string; prefix: string; suffix: string }
export interface AnchorTarget { pageIndex: number; start: number; end: number; quote: TextQuoteSelector }
export type ResolveMethod = 'position' | 'nearby' | 'fuzzy';
export interface ResolvedAnchor { pageIndex: number; start: number; end: number; method: ResolveMethod; score: number }
export function newAnchorId(random?: () => number): string;                     // 6 chars [a-z0-9]
export function createQuoteSelector(pageText: string, start: number, end: number, context?: number): TextQuoteSelector; // context default 32
export function resolveAnchor(target: AnchorTarget, pages: string[]): ResolvedAnchor | null; // null = orphaned
export function paragraphNumber(pageText: string, offset: number): number;      // 1-based, paragraphs split on /\n\s*\n/

// page text: the ONE function that turns pdf.js text items into a page string.
// Reader (browser) and worker (Bun, for FTS + server-side checks) must both use it so offsets agree.
export interface TextItemLike { str: string; hasEOL?: boolean; transform?: number[]; height?: number }
export interface PageText { text: string; itemOffsets: number[] }  // itemOffsets[i] = char offset of item i in text
export function joinTextItems(items: TextItemLike[]): PageText;
```

`joinTextItems`: append each `item.str`; after an item with `hasEOL`, append `'\n'`. If the vertical gap between two
consecutive lines (from `transform[5]`) is greater than 1.5 × line height, append a second `'\n'` so paragraphs become
`\n\n`. Items with empty `str` and `hasEOL` still emit the newline. Normalise nothing else (no whitespace collapsing),
so offsets map 1:1 to items.

`resolveAnchor` algorithm:
1. `position`: `pages[pageIndex].slice(start, end) === quote.exact` → score 1.
2. `nearby`: exact search for `quote.exact` on pages `pageIndex-2 … pageIndex+2` (closest page first). If several hits,
   prefer the one whose surrounding text best matches prefix/suffix. Score 0.9.
3. `fuzzy`: whitespace-insensitive and then approximate (bounded edit distance, ≤ 15% of quote length, use a
   bitap/Myers or windowed Levenshtein; must handle 400-page books in < 200 ms for a 200-char quote) search over all pages;
   prefix/suffix used to break ties. Score in (0, 0.9).
4. Nothing above threshold → `null`.

### `@hoard/markdown`

```ts
import type { Frontmatter, WikiLink, CiteGroup } from '@hoard/core';
export interface ParsedNote {
  frontmatter: Frontmatter; title: string;   // frontmatter.title ?? first H1 ?? file basename
  body: string;                              // markdown without frontmatter
  links: WikiLink[]; citations: CiteGroup[]; // positions relative to `body`
  headings: { depth: number; text: string; id: string }[];
  text: string;                              // plain text for FTS (no markup, no frontmatter)
}
export function parseNote(source: string, opts?: { fallbackTitle?: string }): ParsedNote;

export interface ResolvedLink { href: string; exists: boolean; title?: string }
export interface ResolvedCitation { href: string; label: string; quote?: string; title?: string; missing?: boolean }
export interface RenderContext {
  resolveWikilink(link: WikiLink): ResolvedLink;
  resolveCitation(group: CiteGroup, item: CiteGroup['items'][number]): ResolvedCitation;
  resolveEmbed(link: WikiLink): { href: string; kind: 'image' | 'file' } | null;
  resolveMediaEmbed?(id: string): { href: string; kind: 'image' | 'video' } | null; // ![](media:<id>), unused in MVP
}
export interface RenderResult extends ParsedNote { html: string }
export function renderNote(source: string, ctx: RenderContext, opts?: { fallbackTitle?: string }): Promise<RenderResult>;
```

Rendering rules:
- Wikilink → `<a class="wikilink" href="…" data-exists="true|false">alias ?? target</a>`; missing targets get `data-exists="false"`.
- Embed `![[x.png]]` → `<img class="embed" src="…" alt="x.png">`; non-images → a `wikilink` anchor.
- Citation group → `<span class="cite-group">` containing one `<a class="cite" href="…" data-citekey="…" data-anchor="…" data-quote="…" title="…">label</a>` per item, separated by `; `. Missing citekeys get `class="cite cite-missing"`.
- Wikilinks and citations inside code spans and fenced code are left untouched.
- Output is sanitized with `rehype-sanitize` (GitHub schema extended to allow `class`, `data-*` used above, heading ids).
  Raw HTML in markdown is dropped. `javascript:` URLs never survive.
- Headings get slug ids (use `slugify` from core so `[[Note#Heading]]` hrefs match).

### `@hoard/db`

Drizzle + `bun:sqlite`. `createDb(path: string)` opens the file (WAL, foreign keys on, `busy_timeout` 5000), runs pending
migrations, and returns `{ db, sqlite, close() }`. Migrations live in `packages/db/drizzle/` (drizzle-kit generated) plus a
hand-written SQL migration for FTS5 virtual tables. Export the schema as `schema` and the table objects by name.

Tables (snake_case columns; ids are text, nanoid-style unless noted; timestamps are integer ms):

| Table | Columns |
| --- | --- |
| Better Auth: `user`, `session`, `account`, `verification` | Generated for Better Auth's drizzle adapter. `user` adds `role` (`owner`/`member`, default `member`) and `groups` (JSON text array, default `[]`). |
| `invites` | `token` pk, `role`, `groups` json, `email` nullable, `created_by`, `created_at`, `expires_at`, `used_at` nullable, `used_by` nullable |
| `notes` | `id`, `path` unique (vault-relative, forward slashes, e.g. `notes/heuristics.md`), `slug` (path without `.md`), `title`, `type`, `visibility`, `owner_id`, `tags` json, `aliases` json, `frontmatter` json, `hash` (sha256 of file bytes), `html`, `text`, `mtime`, `indexed_at` |
| `note_links` | `source_id` → notes (cascade), `target` text, `heading`, `target_id` nullable → notes (set null), `embed` bool |
| `people` | `id`, `name`, `name_variants` json, `note_path` nullable, `wikidata_id` nullable, `created_at` |
| `works` | `id`, `citekey` unique, `title`, `subtitle`, `year` int, `language`, `note_path`, `created_at` |
| `work_people` | `work_id`, `person_id`, `role` (`author`/`translator`/`editor`), `position` int; pk(work_id, person_id, role) |
| `editions` | `id`, `work_id`, `label` (e.g. "2011 FSG hardcover"), `isbn`, `publisher`, `language`, `file_path` (library-relative), `file_hash`, `file_size`, `mime`, `page_count`, `page_labels` json (array of printed labels or null), `owner_id`, `visibility` default `private`, `shared_with` json, `is_default` bool, `created_at` |
| `edition_pages` | `edition_id`, `page_index`, `text` (output of `joinTextItems`); pk(edition_id, page_index) |
| `anchors` | `id` (6-char short id, pk), `edition_id`, `page_index`, `page_label`, `start`, `end`, `exact`, `prefix`, `suffix`, `paragraph` int, `rects` json (page-relative 0..1 boxes), `status` (`ok`/`orphaned`), `created_by`, `created_at` |
| `citations` | `id`, `note_id` → notes (cascade), `citekey`, `work_id` nullable, `edition_id` nullable, `anchor_id` nullable, `locator` json, `raw` |
| `reading_positions` | `user_id`, `edition_id`, `page_index`, `scroll` real, `updated_at`; pk(user_id, edition_id) |
| `notes_fts` | FTS5(`title`, `text`, content-less or external content keyed by notes rowid; tokenizer `unicode61 remove_diacritics 2`) |
| `pages_fts` | FTS5 over `edition_pages.text` |

Helpers (in `src/queries/*.ts`, all take the drizzle db as first arg): `searchNotes(db, q, limit)`,
`searchPages(db, q, limit)`, `upsertNoteIndex(db, data)`, `deleteNoteByPath(db, path)`, `getNoteBySlug(db, slug)`,
`getBacklinks(db, noteId)`, `getWorkByCitekey(db, key)`, `getAnchor(db, id)`, `listCitationsForWork(db, workId)`,
`listCitationsForAnchor(db, anchorId)`. FTS queries must escape user input (wrap terms in double quotes) so a stray `"` or
`-` cannot throw.

### `@hoard/storage`

```ts
export function getPaths(env?: Record<string, string | undefined>): { root: string; vault: string; library: string; db: string; derived: string };
export interface BlobStat { size: number; mtime: number; contentType: string }
export interface BlobStore {
  stat(key: string): Promise<BlobStat | null>;
  get(key: string, range?: { start: number; end?: number }): Promise<ReadableStream<Uint8Array> | null>; // end inclusive
  put(key: string, data: Uint8Array | ReadableStream<Uint8Array> | string): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): AsyncIterable<string>;
}
export class LocalFsStore implements BlobStore { constructor(root: string) }
export function sniffContentType(head: Uint8Array, fallbackName?: string): string; // magic bytes first (PDF, PNG, JPEG, GIF, WebP), else extension
export function safeJoin(root: string, key: string): string; // throws on path traversal (.., absolute paths, NUL)
```

### `@hoard/auth`

```ts
export function createAuth(opts: { db: HoardDb; secret: string; baseURL: string }): HoardAuth; // Better Auth instance, email+password, signup disabled for the public
export async function createOwner(auth, db, input: { email: string; password: string; name: string }): Promise<string>;
export async function createInvite(db, input: { createdBy: string; role?: Role; groups?: GroupName[]; email?: string; ttlHours?: number }): Promise<string>; // returns token
export async function acceptInvite(auth, db, input: { token: string; email: string; password: string; name: string }): Promise<string>; // creates the user, marks invite used
export async function getViewer(auth, headers: Headers): Promise<Viewer | null>;
```

Secret from `BETTER_AUTH_SECRET` (dev fallback allowed only when `NODE_ENV !== 'production'`, with a console warning).
Login rate-limited (Better Auth's built-in limiter).

### `@hoard/reader`

React component, browser only. `pdfjs-dist` pinned ≥ 4.2.67 (CVE-2024-4367), `isEvalSupported: false`.

```tsx
export interface ReaderAnchor { id: string; pageIndex: number; start: number; end: number; citedBy: { title: string; href: string }[] }
export interface ReaderProps {
  fileUrl: string;                       // /f/edition/<id>
  initialPage?: number;
  focusAnchor?: { pageIndex: number; start: number; end: number; quote: TextQuoteSelector } | null;
  anchors: ReaderAnchor[];               // margin markers
  pageLabels?: (string | null)[] | null;
  onCite(sel: { pageIndex: number; start: number; end: number; quote: TextQuoteSelector; rects: { x: number; y: number; w: number; h: number }[]; paragraph: number }): Promise<string>; // returns citekey text to copy
  onPositionChange?(pageIndex: number, scroll: number): void;
  onAnchorResolved?(id: string, result: ResolvedAnchor | null): void;
}
export function PdfReader(props: ReaderProps): JSX.Element;
```

Virtualised pages (only render pages near the viewport), text layer for selection, highlight layer, outline sidebar,
page-label aware "go to page", Ctrl/Cmd+F search within the document, dark mode (invert canvas via CSS filter option).
Selection offsets are computed against `joinTextItems(items).text` for that page.

### `apps/worker` CLI (`bun run apps/worker/src/cli.ts <cmd>`)

- `index` — full scan of the vault: parse every `.md`, upsert notes/links/citations/FTS, delete rows for files that are
  gone, then second pass to fill `note_links.target_id` and re-render HTML with resolvers. Skip files whose hash is unchanged
  unless `--force`.
- `watch` — `@parcel/watcher` on the vault; debounce 300 ms; reindex changed files and the notes that link to them.
- `import-pdf <file> --citekey k --title t --author "Name" [--year 2011] [--edition-label l] [--isbn …] [--visibility v]` (no default: new editions start private, existing ones keep theirs)
  — copies into `library/books/<author-slug>/<title-slug>/<hash12>-<file>`, hashes, extracts page text with `pdfjs-dist` legacy build +
  `joinTextItems`, writes `people`, `works`, `work_people`, `editions`, `edition_pages`, `pages_fts`, then reindexes notes
  that cite the citekey.
- `create-owner --email --password --name`.
- `invite [--role member] [--groups family,friends]` — prints `/invite/<token>` URL.
- `seed` — creates the sample vault (≥ 8 notes incl. a post, a journal entry, Bangla text, wikilinks, a missing link,
  citations of all three forms), generates 2 sample PDFs with `pdf-lib` (one ≥ 30 pages with multi-paragraph text and a
  roman-numeral front matter), imports them, creates anchors for the anchored citations used in the vault (by searching
  the extracted page text for the quote), creates owner `owner@hoard.local` / `hoard-owner-dev` and a member
  `family@hoard.local` / `hoard-family-dev` in group `family`, then runs `index`. Idempotent: re-running does not duplicate.

The indexer logic lives in `apps/worker/src/indexer/*.ts` and is exported from `apps/worker/src/index.ts` so the web app
can call `indexFile(path)` right after a save.

### `apps/web`

TanStack Start (React 19, Vite) + Tailwind CSS v4 + shadcn/ui. Dev: `bun --bun vite dev` on port 3000.

Routes:

| Route | Purpose |
| --- | --- |
| `/login` | Email + password sign-in |
| `/invite/$token` | Accept invite, set name + password |
| `/` | Recent notes visible to the viewer, search box, recent reading |
| `/n/$` | Note view by slug (splat): rendered HTML, tags, backlinks panel, "cited works" panel, citation hover cards |
| `/edit/$` and `/new` | CodeMirror 6 editor, live preview pane, `[[` suggests note titles, `[@` suggests citekeys and recent anchors |
| `/search` | `?q=` FTS over notes and book pages (pages only from editions the viewer can view) |
| `/blog` | Posts (`type: post`) the viewer can see, newest first |
| `/library` | Works list with authors, years, edition count |
| `/works/$citekey` | Book page: metadata, editions, anchors (highlights), notes citing it |
| `/people/$id` | Author page: works by role, notes citing their works, optional vault note |
| `/read/$editionId` | PDF reader; `?a=<anchorId>` focuses an anchor, `?p=<pageIndex>` opens a page |
| `/admin` | Owner only: invites, users, reindex button |
| `/f/edition/$id`, `/f/vault/$` | Server routes. Check `canView`, then stream the file with HTTP Range support, correct `Content-Type` from magic bytes, `Content-Disposition: inline` only for PDF and images, `attachment` otherwise, `X-Content-Type-Options: nosniff`, `Cache-Control: private` |

Every server function starts with `const viewer = await requireViewer()` (redirect to `/login` when null) and checks
`canView`/`canEdit` on every item it returns or changes. Lists filter with `canView`. Never trust ids from the client.

Saving a note: the client sends `{ path, content, baseHash }`. If the file's current sha256 ≠ `baseHash`, write
`<name>.conflict-<yyyymmdd-hhmmss>.md` next to it, return `{ conflict: true, conflictPath, diff }`, never overwrite.
Otherwise write the file atomically (temp file + rename) and call the indexer for that file.

Cite flow: `/read/$editionId` → select text → Cite → server fn `createAnchor({ editionId, pageIndex, start, end, quote, rects, paragraph })`
→ checks `canView(edition)` → verifies `quote.exact` against `edition_pages` text → stores anchor → returns
`[@citekey#id]`, which the client copies to the clipboard with a toast.

Security headers on every HTML response: a CSP (`default-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:;
object-src 'none'; frame-ancestors 'none'; base-uri 'self'` plus what Vite dev needs in dev only).

UI: calm, bookish, reading-first. Serif for note body and reader chrome titles, sans for UI. Light and dark mode.
Must work at 375 px wide. No marketing-style hero sections.

## Definition of done for the MVP

- `bun install && bun run seed && bun run dev` gives a working app at http://localhost:3000.
- Sign in as owner; open a seeded note; click an anchored citation → the reader opens at the right page and flashes the passage.
- Select a new passage → Cite → paste the citekey into a note → save → the citation renders with the right label and hover quote.
- Sign in as the family member: private notes and private edition files are hidden (UI and direct URL both return 404/403).
- `bun test` passes; `bun run typecheck` passes.
