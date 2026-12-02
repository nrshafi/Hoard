# Hoard

Personal archive and wiki: markdown notes, a PDF library with paragraph-level citations, and (later) a photo and
video engine, self-hosted on a home server. Start with `README.md` for setup. Long-term plan:
`personal-archive-wiki-plan.md`. Package contracts: `docs/mvp-spec.md` (read it before changing any package's
public API).

## Application Building Context

Read these files in order before implementing anything or making an architectural decision:

1. `context/project-overview.md` — product definition, goals, features and scope
2. `context/architecture.md` — stack, package boundaries, storage, access model and invariants
3. `context/ui-context.md` — theme, colour tokens, typography and component conventions
4. `context/code-standards.md` — implementation rules and conventions
5. `context/ai-workflow-rules.md` — workflow, scoping rules, protected files and the definition of done
6. `context/progress-tracker.md` — current phase, completed work, open questions and next steps

Update `context/progress-tracker.md` (with date and time) after each meaningful implementation change.

If implementation changes the architecture, scope or standards documented in the context files, update the
relevant file before continuing.

## Commands

- `bun install` — install all workspaces
- `bun test` — all tests; `bun test packages/core` for one package
- `bun run typecheck` — tsc in every workspace
- `bun run seed` — sample data and dev accounts into `./data`
- `bun run dev` — web app at http://localhost:3000 (dev accounts: owner@hoard.local / hoard-owner-dev,
  family@hoard.local / hoard-family-dev)
- `bun run index` / `bun run index --force` — reindex the vault into SQLite
- `bun run check:client` — production build plus a scan of the browser bundle for server-only
  code
- Worker CLI: `bun run cli <index|watch|import-pdf|create-owner|invite|seed> ...`
  (`--help` lists the options)

## Rules

- `packages/core` imports nothing runtime-specific (no `bun:*`, `node:*`, DOM). It must run on Cloudflare Workers
  later.
- Every server function and file route checks `canView` / `canEdit` from `@hoard/core`. Files are served only
  through `/f/...`. Denials return 404.
- The vault folder is the source of truth for notes. The database is an index and can be rebuilt with
  `bun run index --force` (users, editions, anchors and reading positions live only in the database).
- Never overwrite a note whose on-disk hash differs from the hash the editor loaded; write a conflict copy.
- Keep `pdfjs-dist` ≥ 4.2.67 and `isEvalSupported: false`.
- Workspace packages export TypeScript source; there is no package build step.
- `apps/web/src/server/*.ts` files that export `createServerFn` must contain nothing else at the top level except
  types and server functions. TanStack Start strips handler bodies from the client build but keeps other
  top-level code and its imports, which drags `bun:sqlite` into the browser and breaks hydration on every page.
  Put helpers in `src/server/*-core.ts` and use them only inside handlers. Check with
  `bun run check:client`.
- SSR-only checks (curl) do not prove a page works: the client can fail to hydrate while SSR returns 200. Check UI
  changes in a real browser.
- Never delete or overwrite anything under `data/` outside the app's own write paths; it is the user's archive.

## Documentation and API Verification

Never rely on trained model memory or assumptions for external APIs, libraries, frameworks, SDKs, or CLI tools.
Training data is often outdated and out of sync with installed package versions.

### Verification Scope

- Mandatory for all third-party dependencies, frameworks, SDKs, external APIs and CLI tools.
- Core language built-ins (standard library features of the language itself) do not require documentation lookups.

### Verification Hierarchy

1. **Check installed versions.** Inspect the relevant `package.json` (and `bun.lock`) for the exact installed major
   and minor versions before querying documentation. Current versions are listed in `context/architecture.md`.
2. **Query official documentation, in this priority order:**
   - Priority 1: the package's own CLI or help (for example `bunx drizzle-kit --help`, `bunx shadcn --help`,
     `bun --help`).
   - Priority 2: Context7 through the `find-docs` skill (`npx ctx7@latest library <name> "<query>"`, then
     `npx ctx7@latest docs <libraryId> "<query>"`).
   - Priority 3: direct web fetch of official documentation, or a targeted web search.
3. **Halt when docs are unavailable.** If documentation cannot be retrieved through any of the above methods, stop
   and notify the user. Never write code based on unverified assumptions.

### Additional Verification Standards

- **Local type definitions as ground truth**: when documentation and local code diverge, inspect the installed
  `.d.ts` files under `node_modules` or run `bun run typecheck`. The installed definitions for the active version
  are the final authority. (Example: this TanStack Start version uses `.validator()`, not `.inputValidator()`.)
- **CLI flag verification**: never guess CLI flags. Run `<command> --help` or check official documentation before
  using unfamiliar flags.
- **Major version migration discipline**: when touching features that depend on a recent major upgrade, read the
  official migration guide first, so deprecated idioms do not get mixed into modern code.
- **Doc citation in progress records**: record the documentation URL, CLI command or Context7 query used when
  introducing a new API pattern or library configuration, under "Documentation Sources" in
  `context/progress-tracker.md`.

## Project Skills (`.agents/skills/`)

Read the matching `SKILL.md` before working in that area:

| Area | Skills |
| --- | --- |
| Bun runtime, workspaces, tests | `bun`, `tdd` |
| Database, FTS5, migrations | `sqlite-database-expert`, `drizzle-orm-patterns` |
| Auth | `better-auth-best-practices` |
| Web app | `tanstack-start`, `tanstack-router`, `tanstack-query`, `vercel-react-best-practices` |
| UI | `shadcn`, `frontend-design`, `accessibility` |
| Module design, domain terms | `codebase-design`, `domain-modeling` |
| Library docs lookup | `find-docs` (`npx ctx7@latest`) |
| Later: Cloudflare demo | `workers-best-practices`, `wrangler` |
| Working from the spec | `implement` |

Registry skills are pinned in `skills-lock.json`; update them with `npx skills update`.
