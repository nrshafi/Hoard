# Hoard

A private archive and wiki you host at home. Notes are plain markdown files you can also open in Obsidian. Books
are PDFs in normal folders. A citation in a note points at one passage in one edition of a book, and a click opens
the built-in reader at that page with the passage highlighted. Family members get their own accounts and see only
what you share with them.

Hoard indexes your folders. It never moves your files into a private format: the SQLite database is an index next
to the files, and if the app stops working, your notes and books are still ordinary files.

> Status: MVP. Wiki, library, reader, citations and accounts work. The photo and video engine, OCR and the
> Cloudflare demo are planned (see [Roadmap](#roadmap)).

## Features

- **Wiki.** Markdown vault with frontmatter, `[[wikilinks]]`, `![[embeds]]`, backlinks, full-text search and a
  blog index. Web editor (CodeMirror 6) with live preview and autocomplete for `[[` notes and `[@` citations.
  Saves never overwrite a file that changed on disk; you get a conflict copy instead.
- **Citations.** Pandoc syntax, so files stay valid in Obsidian, Pandoc and Zotero workflows:

  | You write | It renders as | A click opens |
  | --- | --- | --- |
  | `[@kahneman2011]` | Kahneman 2011 | the book page |
  | `[@kahneman2011, p. 142]` | Kahneman 2011, p. 142 | the reader at printed page 142 |
  | `[@kahneman2011#a7f3k2]` | Kahneman 2011, p. 142, ¶3 (hover shows the quote) | the reader, passage highlighted |

  Anchors store the quoted text with its surrounding context, so they still resolve after you replace a scan or
  re-run OCR (exact position, then nearby pages, then a fuzzy search of the whole book).
- **Reader.** pdf.js reader with select-to-cite, highlights, margin markers that link back to citing notes,
  outline, printed page labels (roman numerals too), in-book search, zoom, dark mode and a saved reading position.
- **Library.** Book and author pages that list editions, highlights and every note citing them.
- **Accounts.** No public signup. The owner invites family and friends. Every note, book and file is `private`,
  `family`, `friends` or visible to all `users`. Book files stay private even when notes quoting them are shared.
- **Bangla.** Bangla text, tags and slugs work throughout; fonts are bundled.

## Quick start

Requirements: [Bun](https://bun.sh) 1.4 or newer.

```sh
bun install
bun run seed     # sample notes, two generated books, anchors and two accounts in ./data
bun run dev      # http://localhost:3000
```

Sign in with one of the seeded accounts:

| Account | Password | Role |
| --- | --- | --- |
| `owner@hoard.local` | `hoard-owner-dev` | owner, sees everything |
| `family@hoard.local` | `hoard-family-dev` | member of `family` |

Then try the core flow: open **Marginalia and Memory**, click the citation "Vance 2021, p. 21, ¶3", select another
sentence in the reader, click **Cite**, paste the copied `[@vance-archive#…]` into a note and save.

To start over: `rm -rf data && bun run seed`.

## Using your own data

```sh
# create the owner account (instead of seeding)
bun run cli create-owner --email you@example.com --password '…' --name "Your Name"

# import a book (use an absolute path: the CLI runs from apps/worker)
bun run cli import-pdf ~/Books/thinking.pdf \
  --citekey kahneman2011 --title "Thinking, Fast and Slow" --author "Daniel Kahneman" --year 2011

# invite a family member (prints a link)
bun run cli invite --groups family

# keep the index up to date while you edit the vault in Obsidian
bun run watch
```

Put notes in `data/vault/` (or point `HOARD_DATA_DIR` at your own folder). A note's frontmatter controls who sees it:

```yaml
---
title: Heuristics and biases
type: note            # note | post | journal
visibility: family    # private | family | friends | users (default: private)
tags: [psychology]
aliases: [System 1]
---
```

## Configuration

Copy `.env.example` to `.env` in the repo root. The root scripts (`bun run dev`, `seed`, `index`, `watch`, `cli`,
`build`, `start`) load it; relative paths in it resolve from the repo root. All settings are optional in development.

| Variable | Purpose | Default |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | Signs sessions. **Required in production** (`openssl rand -base64 32`). | insecure dev value, with a warning |
| `HOARD_DATA_DIR` | Data directory | `./data` |
| `HOARD_BASE_URL` | Public URL, used for invite links and sign-in origin checks | `http://localhost:3000` |
| `HOARD_TRUSTED_ORIGINS` | Extra origins allowed to sign in (LAN or tailnet hostnames), comma-separated | none |
| `HOARD_TRUST_PROXY` | Set to `1` only behind a proxy you control that sets `X-Forwarded-For` | unset |

The data directory looks like this:

```
data/vault/       markdown notes: the source of truth for the wiki
data/library/     PDFs, under books/<author>/<title>/
data/db/          hoard.sqlite: index, users, editions, anchors (back this up)
data/derived/     rebuildable output (thumbnails, OCR) — not used yet
```

## Production

```sh
bun run build
BETTER_AUTH_SECRET=… HOARD_BASE_URL=https://hoard.your-tailnet.ts.net bun run start
```

The plan is to run it on a home server reachable only over Tailscale, with no open router ports. Back up
`data/vault`, `data/library` and `data/db`; `data/derived` can be rebuilt.

## Development

| Command | What it does |
| --- | --- |
| `bun test` | All tests (`bun test packages/core` for one package) |
| `bun run typecheck` | TypeScript in every workspace |
| `bun run index --force` | Rebuild the note index from the vault |
| `bun run check:client` | Production build plus a check that no server-only code reached the browser bundle |
| `bun run cli --help` | All worker commands |

Repository layout:

```
apps/web            TanStack Start app: pages, server functions, /f file routes
apps/worker         CLI: indexer, watcher, PDF import, seed, accounts and invites
packages/core       permissions, citation and wikilink parsers, anchor resolver (runtime-agnostic)
packages/markdown   markdown parsing and sanitized rendering
packages/db         Drizzle schema, migrations, FTS5 search, queries
packages/storage    data paths, file store, content-type sniffing, safe paths
packages/auth       Better Auth setup, owner and invites
packages/reader     React PDF reader on pdf.js
```

Stack: Bun, TypeScript, TanStack Start, React 19, Tailwind CSS 4 with shadcn/ui, SQLite with Drizzle and FTS5,
Better Auth, unified/remark, CodeMirror 6, pdf.js.

Documentation for contributors and coding agents:

- [`AGENTS.md`](AGENTS.md) — rules and commands for anyone (or any agent) changing the code
- [`context/`](context) — product overview, architecture, UI, code standards, workflow and progress
- [`docs/mvp-spec.md`](docs/mvp-spec.md) — contracts between the packages
- [`personal-archive-wiki-plan.md`](personal-archive-wiki-plan.md) — the full plan: hardware, backups, media
  engine, Cloudflare demo

## Security model

- Every page and file request checks permissions; anything you may not see returns 404.
- Files are served only through permission-checked routes, never from a static folder.
- Note HTML is sanitized; a strict Content Security Policy is set on every response.
- A member's note can never reveal titles or quotes of things that member cannot see.
- Login is rate-limited. Invite links are single-use and expire.

## Roadmap

From the plan, in order:

1. Use it with real data: 20 books, one article with 10 anchored citations.
2. Anchor repair list, OCR for scanned and Bijoy-encoded Bangla PDFs, git history for the vault.
3. Passkeys and TOTP for the owner.
4. Cloudflare Workers demo on sample data.
5. Media engine: photos and videos with thumbnails, timeline, albums, Google Takeout and phone import.
6. One search box and one timeline over everything; later semantic photo search and an EPUB reader.
