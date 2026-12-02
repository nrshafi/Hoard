# Code Standards

## General

- Keep modules small and single-purpose; prefer deep modules with narrow interfaces (see the `codebase-design`
  skill).
- Fix root causes. Do not layer workarounds over a bug in a lower package; fix the package and add a test.
- Do not change a package's public API without updating `docs/mvp-spec.md`.
- Write tests first for logic (`tdd` skill). Every bug fix gets a regression test.

## TypeScript

- Strict mode everywhere (`tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`).
- No `any`. Use explicit interfaces or narrow types; use `import type` for type-only imports.
- Validate unknown input at system boundaries: zod validators on every server function, argument checks in the CLI,
  defensive parsing of frontmatter and JSON columns.
- ESM only. Workspace packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`); no build step.

## TanStack Start (apps/web)

- Server functions use `createServerFn({ method }).validator(schema).handler(...)` (this version uses
  `.validator`, not `.inputValidator`). Each handler starts with `requireViewer()` or `requireOwner()` from
  `src/server/context.ts`.
- A `src/server/<area>.ts` file holds only types and `createServerFn` exports. Helpers go in
  `src/server/<area>-core.ts` and are referenced only inside handlers. Never import `*-core.ts`, `@hoard/db`,
  `@hoard/worker`, `@hoard/auth`, `@hoard/storage` or `node:*` from components or routes.
- Unused imports in server function files are not stripped from the client bundle; keep imports exact.
- Browser-only libraries (pdf.js, CodeMirror) are mounted client-only (`ClientOnly` + `React.lazy`).
- Route guards: `beforeLoad: requireUser` (or `requireOwnerUser`) from `src/lib/guards.ts`.
- Verify UI changes in a real browser; an SSR 200 from curl does not prove the page hydrates.

## Styling

- Use the CSS variable tokens and Tailwind theme from `apps/web/src/styles/app.css` (see `ui-context.md`).
  No hard-coded colours in components.
- Rendered note HTML is styled through `.prose-note`; the reader is themed through `--reader-*` variables.
- Every page must work at 375 px wide without horizontal scrolling.

## Server Routes and Server Functions

- Validate and parse input before any logic runs.
- Enforce auth and `canView`/`canEdit` before reading or changing anything. Return 404 (not 403) for items the
  viewer may not see, so existence does not leak.
- File responses: `Content-Type` from magic bytes, `inline` only for PDF and raster images, `nosniff`,
  `Cache-Control: private`, HTTP Range support.

## Data and Storage

- Note content belongs in vault files; the database stores the index and rendered HTML.
- Binary files belong in the library or vault folders, never in SQLite.
- Schema changes go through drizzle-kit (`bun run db:generate` in `packages/db`); hand-written SQL (FTS) goes in a
  custom migration. Never edit an applied migration.
- FTS queries go through the db helpers, which quote user input.
- All file paths from clients or frontmatter pass through `safeJoin` / `validateVaultNotePath`.
- Writes to vault files are atomic (temp file + rename) and hash-checked.

## File Organization

- `packages/<name>/src/` — package source; `index.ts` is the public API. Tests in `test/` or next to the code
  as `*.test.ts`.
- `packages/db/drizzle/` — migrations.
- `apps/worker/src/{indexer,library,seed}/` — indexer, PDF import, seed; `cli.ts` is the entry point.
- `apps/web/src/routes/` — file routes (pages and `/api`, `/f` server routes).
- `apps/web/src/server/` — server functions (`<area>.ts`) and server-only helpers (`<area>-core.ts`, `context.ts`).
- `apps/web/src/components/ui/` — generated shadcn components. `src/components/<area>/` — app components.
- `apps/web/src/lib/` — client-safe helpers (auth client, guards, utils, security headers).
