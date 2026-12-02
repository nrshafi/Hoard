# Hoard

Personal archive and wiki. Plan: `personal-archive-wiki-plan.md`. MVP scope and the package contracts:
`docs/mvp-spec.md` (read it before changing any package's public API).

## Commands

- `bun install` — install all workspaces
- `bun test` — all tests; `bun test packages/core` for one package
- `bun run typecheck` — tsc in every workspace
- `bun run seed` — sample data + dev accounts into `./data`
- `bun run dev` — web app at http://localhost:3000 (dev accounts: owner@hoard.local / hoard-owner-dev,
  family@hoard.local / hoard-family-dev)
- `bun run --filter @hoard/web check:client` — production build + scan the browser bundle for server-only code
- Worker CLI: `bun run --filter @hoard/worker cli <index|watch|import-pdf|create-owner|invite> ...`

## Rules

- `packages/core` imports nothing runtime-specific (no `bun:*`, `node:*`, DOM). It must run on Cloudflare Workers later.
- Every server function and file route checks `canView` / `canEdit` from `@hoard/core`. Files are served only through `/f/...`.
- The vault folder is the source of truth for notes. The database is an index and can be rebuilt with `bun run index --force`.
- Never overwrite a note whose on-disk hash differs from the hash the editor loaded; write a conflict copy.
- Keep `pdfjs-dist` ≥ 4.2.67 and `isEvalSupported: false`.
- Workspace packages export TypeScript source; there is no package build step.
- `apps/web/src/server/*.ts` files that export `createServerFn` must contain nothing else at the top level except
  types and server functions. TanStack Start strips handler bodies from the client build but keeps other top-level
  code and its imports, which drags `bun:sqlite` into the browser and breaks hydration on every page. Put helpers in
  `src/server/*-core.ts` and use them only inside handlers. Check with `bun run --filter @hoard/web check:client`.
- SSR-only checks (curl) do not prove a page works: the client can fail to hydrate while SSR returns 200.

## Project skills (`.claude/skills/`)

Read the matching SKILL.md before working in that area:

| Area | Skills |
| --- | --- |
| Bun runtime, workspaces, tests | `bun`, `tdd` |
| Database, FTS5, migrations | `sqlite-database-expert`, `drizzle-orm-patterns` |
| Auth | `better-auth-best-practices` |
| Web app | `tanstack-start`, `tanstack-router`, `tanstack-query`, `vercel-react-best-practices` |
| UI | `shadcn`, `frontend-design`, `accessibility` |
| Module design, domain terms | `codebase-design`, `domain-modeling` |
| Library docs lookup | `find-docs` (`npx ctx7@latest`) — use it instead of guessing APIs |
| Later: Cloudflare demo | `workers-best-practices`, `wrangler` |
| Working from the spec | `implement` |
