# Hoard

## Overview

Hoard is a private archive and wiki for one person and their family, self-hosted on a home server. It indexes
plain folders and never locks data inside a database: notes are Obsidian-compatible markdown files, books are PDFs
in normal folders, and SQLite holds only a rebuildable index. Its key feature is paragraph-level citations: a note
can cite one passage in one specific PDF edition, and a click opens the built-in reader at that page with the
passage highlighted. Later phases add a photo and video engine for several TB of media.

Full plan: `personal-archive-wiki-plan.md`. MVP contracts between packages: `docs/mvp-spec.md`.

## Goals

1. Every note, book and file stays readable without Hoard (plain markdown and PDFs on disk).
2. A citation `[@citekey#anchor]` in a note opens the cited passage in under two clicks and survives a replaced
   scan or a new OCR run (fuzzy re-anchoring).
3. Family members see only what is shared with them. Book files stay private even when notes citing them are shared.
4. Runs on a home NAS-class server, reachable only over Tailscale. A Cloudflare free-tier demo runs the same code
   on sample data (later).

## Core User Flow

1. The owner signs in (accounts come from the CLI or invite links; there is no public signup).
2. They open a book in the reader, select a passage and click **Cite**. The app saves an anchor and copies
   `[@citekey#anchorid]`.
3. They paste the citekey into a note in the editor (or in Obsidian) and save.
4. The note renders the citation as "Author Year, p. 142, ¶3" with a hover card showing the quote.
5. Clicking the citation opens `/read/<edition>?a=<anchorid>`: the reader scrolls to the page and flashes the
   passage. The reader's margin markers link back to every note that cites it.
6. A family member signs in and sees only notes, books and files visible to them.

## Features

### Wiki

- Markdown vault (`notes/`, `people/`, `works/`, `journal/`, `posts/`) with YAML frontmatter
  (`title`, `type`, `visibility`, `tags`, `aliases`, `owner`, `date`).
- Wikilinks `[[Note]]`, `[[Note#Heading|Alias]]`, embeds `![[file.png]]`, automatic backlinks.
- CodeMirror 6 editor with live preview and `[[` / `[@` autocomplete.
- Saves never overwrite a file that changed on disk; a conflict copy is written instead.
- Full-text search (SQLite FTS5) over notes and book pages. Blog index of `type: post` notes.

### Library and citations

- Person, work, edition, anchor and citation model. CLI import of PDFs with page-text extraction.
- Book and author pages listing editions, highlights and every note that cites them.
- PDF reader (pdf.js): virtualised pages, text layer, cite flow, anchor highlight, margin markers, outline,
  printed page labels, in-book search, zoom, dark mode, saved reading position.
- Pandoc citation syntax: `[@key]`, `[@key, p. 142]`, `[@key#a7f3k2]`, `[see @a, pp. 3-5; @b]`.

### Accounts and sharing

- Roles `owner` and `member`, groups `family` and `friends`, invite links.
- Visibility per item: `private`, `family`, `friends`, `users`. One `canView()` function decides access.
- Files are served only through permission-checked routes (`/f/...`) with range support.

## Scope

### In Scope (MVP, done)

- Plan phases 1 to 3 without hardware: monorepo, accounts and invites, vault wiki, library, reader and citations,
  seed data, worker CLI.

### Out of Scope (for now)

- Media engine (photos, video, thumbnails, Takeout and phone importers): plan phase 4.
- OCR with OCRmyPDF/Tesseract and Bangla Bijoy-font detection.
- Cloudflare Workers demo (D1/R2 adapters), passkeys and TOTP, EPUB reader, git auto-commit of the vault,
  Open Library and Wikidata metadata lookup, public blog export.
- Server hardware, ZFS, backups and Tailscale setup (plan phase 0; outside this repo except future `deploy/`).

## Success Criteria

1. `bun install && bun run seed && bun run dev` gives a working app at http://localhost:3000. (Met.)
2. The owner opens a seeded note, clicks an anchored citation, and the reader opens at the right page and flashes
   the passage. (Met, verified in a browser.)
3. Selecting a new passage, citing it, pasting the citekey into a note and saving renders the right label and hover
   quote. (Met, verified in a browser.)
4. The family member cannot see private notes, books or files in the UI or by direct URL (404). (Met.)
5. `bun test`, `bun run typecheck` and `check:client` pass. (Met.)
6. Plan exit gates still open: daily writing for two weeks; 20 real books and an article with 10 anchored
   citations that still resolve after OCR runs again.
