# Architecture Context

## Stack

| Layer | Technology (installed version) | Role |
| --- | --- | --- |
| Runtime | Bun 1.4, TypeScript ~5.9 (strict) | Runs the web server, worker CLI and tests (`bun test`) |
| Framework | TanStack Start 1.170 + Router + Query, React 19, Vite 8 | Routes, SSR, server functions, server routes |
| UI | Tailwind CSS 4.3, shadcn/ui (`base-nova` style on Base UI), lucide-react, sonner | Components and styling |
| Auth | Better Auth 1.7 (email + password, Drizzle adapter) | Sessions, invites, rate limiting |
| Database | SQLite via `bun:sqlite`, Drizzle ORM 0.45, drizzle-kit 0.31, FTS5 | Index, users, anchors, search |
| Markdown | unified 11, remark, rehype, rehype-sanitize | Note parsing, rendering, sanitising |
| Editor | CodeMirror 6 | Note editing with autocomplete |
| PDF | pdfjs-dist 6.5 (browser reader and worker text extraction), pdf-lib (seed PDFs) | Reader and page text |
| Files | Local filesystem behind a `BlobStore` interface | Vault, library, derived files |
| Watcher | @parcel/watcher 2.6 (falls back to `fs.watch`) | Reindex on vault changes |

## System Boundaries

- `packages/core` — Domain types, `canView`/`canEdit`, wikilink and citation parsers, slugify, citation labels,
  anchor creation and resolution, `joinTextItems`. Pure TypeScript, no runtime-specific imports.
- `packages/markdown` — `parseNote` (sync) and `renderNote` (async with resolvers). Owns the sanitize schema.
- `packages/db` — Drizzle schema, migrations (`drizzle/`), `createDb`, query helpers, FTS escaping. All helpers are
  synchronous (bun-sqlite).
- `packages/storage` — Data-dir paths (`getPaths`), `BlobStore`, `LocalFsStore`, `sniffContentType`, `safeJoin`.
- `packages/auth` — Better Auth factory, owner and invite helpers, session to `Viewer` mapping.
- `packages/reader` — Browser-only React PDF reader. Knows nothing about the database or the app's routes.
- `apps/worker` — CLI and library: vault indexer (one-shot and watch), viewer-scoped render context, PDF import and
  text extraction, seed. The web app imports `indexFile`, `indexVault`, `createRenderContext` from it.
- `apps/web` — TanStack Start app. `src/routes` (pages and server routes), `src/server` (server functions and
  server-only helpers), `src/components`, `src/lib`.

Dependency direction: `core` ← `markdown`, `db` ← `auth`, `storage`; `worker` uses all of them; `web` uses all
packages plus `worker`. `reader` depends only on `core`.

## Storage Model

- **Vault (`data/vault/`)**: markdown notes, the source of truth for all note content. Obsidian can open it.
- **Library (`data/library/books/<author>/<title>/`)**: PDF originals. New imports are named
  `<hash12>-<basename>` so two editions never overwrite each other.
- **SQLite (`data/db/hoard.sqlite`)**: users and sessions, invites, the note index (rendered HTML, links,
  citations), people, works, editions, extracted page text, anchors, reading positions, FTS5 tables.
  Notes can be rebuilt from the vault with `bun run index --force`. Users, anchors, editions and reading positions
  live only here, so the database must be backed up.
- **Derived (`data/derived/`)**: reserved for thumbnails, previews and OCR output. Always rebuildable.

`HOARD_DATA_DIR` moves the whole data directory (default `./data`; relative paths resolve from the repo root).
The root `.env` is loaded by the root scripts through `bun run --env-file=.env`.

## Auth and Access Model

- Users sign in with email and password through Better Auth. Public signup is disabled; the owner is created by
  the CLI, members through single-use invite links that carry role and groups.
- Every note, edition and file has an owner and a visibility (`private`, `family`, `friends`, `users`), and
  editions can also be shared with named users. Notes default to `private`, editions too.
- `canView(viewer, item)` in `packages/core`: no viewer → no; role `owner` → yes; item owner or `sharedWith` → yes;
  otherwise by visibility and the viewer's groups. `canEdit`: role `owner` or the item's owner.
- Every server function calls `requireViewer()` and checks `canView`/`canEdit` on each item it returns or changes.
  Lists are filtered; ids from the client are only lookup keys.
- Rendered HTML is scoped to the note's author and audience: a citation shows its quote and title only if the
  author can view the edition (so the owner's family notes show quotes from private books); a wikilink resolves
  only if everyone in the note's audience can view the target, otherwise it renders as missing.
- Members get a vault file only if an owner-written note they can view embeds that exact path. Every denial on a
  file route is a 404.
- Login rate limits key on the TCP peer address; forwarding headers are trusted only with `HOARD_TRUST_PROXY=1`.

## Invariants

1. `packages/core` imports nothing from `bun:*`, `node:*` or the DOM.
2. Files are served only through `/f/edition/$id` and `/f/vault/$`, never from a static path.
3. Every server function and server route checks permissions with `canView`/`canEdit` before returning or
   changing data.
4. The vault is the source of truth for notes; the indexer never writes to vault files, and the web app writes
   only through `saveNote`/`createNote` (atomic, hash-checked, conflict copy on mismatch).
5. Page text offsets come from `joinTextItems` on both sides (browser reader and worker extraction), so anchors
   created in the browser match `edition_pages` text.
6. `apps/web/src/server/*.ts` files that export `createServerFn` contain only types and server functions at the
   top level. Helpers live in `*-core.ts` and are used only inside handlers, so server code never reaches the
   browser bundle.
7. Stored note HTML is sanitized by `packages/markdown`; client input is never rendered as HTML.
8. `pdfjs-dist` stays ≥ 4.2.67 with `isEvalSupported: false` (CVE-2024-4367).
