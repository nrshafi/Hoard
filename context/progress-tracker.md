# Progress Tracker

Update this file after every meaningful implementation change with the current date and time.

Last updated: 2026-12-03 02:50 BST

## Current Phase

- MVP complete (plan phases 1 to 3 in code, without hardware or deployment). Work is committed on `feat/mvp`, not
  yet merged or pushed.

## Current Goal

- Use the MVP with real data to pass the plan's exit gates, then pick the next unit from "Next Up".

## Completed

- 2026-12-03 — Monorepo scaffold (Bun workspaces, strict TypeScript, `.env.example`).
- 2026-12-03 — `packages/core`: permissions, wikilink and citation parsers, slugify with Bangla support, citation
  labels, anchor creation, `joinTextItems`, resolver (position → nearby pages → fuzzy; ~70 ms for a 200-char
  quote over 400 pages).
- 2026-12-03 — `packages/markdown`: parse and render with wikilinks, embeds, citations, sanitize schema.
- 2026-12-03 — `packages/storage`, `packages/db` (schema, FTS5 migration, query helpers), `packages/auth`
  (Better Auth, invites, rate limiting).
- 2026-12-03 — `packages/reader`: pdf.js reader with cite flow, highlights, margin markers, outline, search.
- 2026-12-03 — `apps/worker`: indexer (one-shot and watch), viewer-scoped rendering, `import-pdf`, `seed`,
  `create-owner`, `invite`.
- 2026-12-03 — `apps/web`: shell, auth and invites, `/f` file routes, library, reader, admin, wiki pages, editor,
  search, blog.
- 2026-12-03 — Security review: 10 confirmed findings fixed with regression tests (member vault-file access,
  private titles and quotes leaking into rendered HTML, work metadata visibility, spoofable rate-limit IP, PDF
  overwrite on import, visibility reset on re-import, seed overwriting edited notes, conflict-copy collisions and
  save race, unreadable vault deleting the index, one-way orphan flag).
- 2026-12-03 — Browser end-to-end check of the Definition of Done (owner and family member, 375 px). Found and fixed
  server code leaking into the client bundle (hydration broke on every page); added `check:client`.
- 2026-12-03 — 14 commits (`main`: plan; `feat/mvp`: 13). 391 tests pass, 8 workspaces typecheck.
- 2026-12-03 02:25 — Filled in `context/`, updated `AGENTS.md`, added `README.md`.
- 2026-12-03 02:40 — Fixed configuration loading: the root `.env` was never read (scripts run from package
  directories) and a relative `HOARD_DATA_DIR` resolved against each package directory. Root scripts now pass
  `--env-file=.env`; `getPaths` resolves relative paths from the repo root (regression test in
  `packages/storage/test/storage.test.ts`). Added root scripts `watch`, `cli`, `build`, `start`, `check:client`.

## In Progress

- None.

## Next Up

1. Merge `feat/mvp` into `main` (and push or open a PR, if a remote is added).
2. Load real data: import ~20 books, write one article with 10 anchored citations (plan phase 3 gate).
3. Anchor repair list for orphaned anchors (UI on the work page, owner only).
4. OCR job: OCRmyPDF + Tesseract (`ben+eng`) into `data/derived/`, Bijoy-font detection (few characters in
   U+0980–U+09FF → `--force-ocr`), re-extract page text, re-resolve anchors.
5. Git auto-commit of the vault every 10 minutes.
6. Passkeys/TOTP for the owner account, persistent rate-limit storage.
7. Cloudflare demo: D1 and R2 adapters, Workers build in CI.
8. Phase 4: media engine.

## Open Questions

- Which project name does he pick? The repo uses "Hoard" for now (plan lists Lidless, Drishti, Commonplace, …).
- How many family and friends get accounts, and do any use iPhones?
- How many TB per source (HDDs, Google, phones)?
- Hours per week available (roadmap assumes 10 to 15)?
- Public blog later? (Decides the export format.)
- Which reference manager does he use today? A Zotero/BibTeX import would seed the library.
- Should a member's note that links to a note its audience cannot see render as "missing" (current) or as plain
  text without a "create note" link?
- Should the paragraph number (¶) skip headings? Today a chapter heading counts as a paragraph.
- Should the reader's dark mode follow the app theme automatically?

## Architecture Decisions

- **Files first, SQLite as index.** Notes and books stay usable without the app; the index is rebuildable.
- **Anchors on the W3C TextQuoteSelector model** (quote + prefix + suffix, position as a hint) so citations survive
  re-scans and OCR; ¶ numbers are display-only.
- **One `joinTextItems` for browser and worker** so browser-created offsets match stored page text; the server
  re-validates every new anchor against `edition_pages`.
- **Viewer-scoped rendering.** Stored HTML is rendered for the note's author and audience. Owner notes may quote
  private books (plan: family sees the quote, not the PDF); member notes cannot leak what the member cannot see.
- **404 for every denial** on pages and file routes, so the existence of private items does not leak.
- **Server function files contain only server functions** (`*-core.ts` for helpers). TanStack Start keeps other
  top-level code in the client bundle; this broke hydration once.
- **Library files named `<hash12>-<basename>`** so two editions with the same author, title and file name cannot
  overwrite each other.
- **Seed never overwrites existing vault files** (exclusive create), so re-seeding is safe after edits.
- **Rate limit keyed on the TCP peer** (`x-hoard-client-ip` set by `server.ts`); forwarding headers only with
  `HOARD_TRUST_PROXY=1`.

## Documentation Sources

Doc lookups for the MVP were done with `npx ctx7@latest` (the `find-docs` skill) by the build agents; the exact
queries were not recorded. Behaviour confirmed against installed code:

- TanStack Start 1.170: `createServerFn().validator()` (not `.inputValidator`); `getRequest` from
  `@tanstack/react-start/server` (declared in `@tanstack/start-server-core/dist/esm/request-response.d.ts`); the
  client build strips handler bodies and the imports only they use, but keeps other top-level code and imports
  (confirmed by inspecting Vite's client transform of `src/server/notes.ts`).
- Vite 8: `ssr.external` rejects regular expressions, so `bun:*` externals use a small plugin in
  `apps/web/vite.config.ts`.
- pdfjs-dist 6.5: `disableFontFace` only affects glyph drawing; `useSystemFonts` can change text for non-embedded
  fonts, so the worker uses the browser defaults (checked in the pdf.js source).
- Better Auth 1.7: `advanced.ipAddress` for rate-limit IP headers, `trustedOrigins`, internal adapter for
  server-side user creation with signup disabled.
- Bun 1.4: `bun run --help` lists `--env-file=<val>`; tested that a root `.env` passed this way reaches
  `--filter` child scripts and that a missing file is ignored. Without it, Bun loads `.env` only from the
  working directory, which is the package directory under `--filter` (tested).
- Base UI (`@base-ui/react` 1.9): a component rendered through `render` as a non-button needs
  `nativeButton={false}` (console warning in the browser).

## Session Notes

- Dev accounts after `bun run seed`: `owner@hoard.local` / `hoard-owner-dev`, `family@hoard.local` /
  `hoard-family-dev`. Seeded books: `vance-archive` (family, 34 pages, roman front matter) and
  `pendelton-letters` (private). Anchors `k3m9p2`, `m7q4x9`, `r2v8n5`.
- The browser check added a line ("Good habits matter: …") and anchor `6ui1ea` to the sample data in `./data`
  (gitignored). `rm -rf data && bun run seed` resets it.
- Skills live in `.agents/skills/` (moved from `.claude/skills/`); `CLAUDE.md` only imports `AGENTS.md`.
- `@parcel/watcher`'s postinstall is blocked by Bun; its prebuilt Windows binary works, and the watcher falls back
  to `fs.watch` if it does not load.
