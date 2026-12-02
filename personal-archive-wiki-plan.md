# Personal archive and wiki: build plan

As of 2026-12-03. Shared doc version: https://claude.ai/artifact/LNpHNP7ykHNcpo6CCkHDfx

Build one custom TypeScript app (TanStack Start on Bun) on a home NAS. The app indexes plain folders and never locks the data inside a database. Phase 1 is the wiki, the PDF library and paragraph-level citations. Phase 2 is the photo and video engine for the few TB of media. A Cloudflare free-tier demo runs the same code on sample data.

## Project name options

The brief was "think of eye of Sauron": one place that sees everything he has collected. Pick one, then check GitHub, npm and the domain before committing to it.

| Name | Meaning | Why it fits | Watch out for |
| --- | --- | --- | --- |
| **Lidless** (recommended) | From "the Lidless Eye", the eye that never closes | Keeps the Sauron idea without using a Tolkien name. Short, easy to type, works as a domain or CLI name. | A plain English word, so some search noise. |
| Drishti (দৃষ্টি) | Bangla for "sight" or "vision" | The same all-seeing idea, in his own language. | Spelling varies in Latin script (Drishti, Dristi). |
| Commonplace | A commonplace book: the notebook scholars kept for quotes, notes and sources | Matches the citation system. This is the historical form of a personal wiki. | Also an ordinary English adjective. |
| Shonchoy (সঞ্চয়) | Bangla for "collection" or "savings" | Says what the app is for: everything he collected over the years. | Hard to spell for non-Bangla speakers. |
| Hoard | A dragon's hoard | Everything kept in one guarded place. Fun and short. | Reads as clutter to some people. |
| Smriti (স্মৃতি) | Bangla for "memory" | Fits the photos, videos and journal. | Common word, many existing apps. |
| Marginalia | Notes written in the margins of books | Fits the reader and citation features. | An existing search engine already uses this name. |

Avoid Palantír, Barad-dûr and other Tolkien names for the public demo. Palantir is also a large company's trademark, and the Tolkien estate enforces its rights.

## Decisions so far

These came from two rounds of questions. Everything below builds on them.

| Area | Decision | What it means for the build |
| --- | --- | --- |
| Hosting | Home server (NAS class) with a separate backup | All originals stay at home. No monthly storage bill for the main copy. |
| Demo | Public web demo on the Cloudflare free tier | Same codebase, sample data only. Runtime-specific code goes behind adapters. |
| Build path | Custom app, open-source libraries, existing apps as design references | Immich, Zotero, Hypothesis and Obsidian are studied, not embedded. |
| Stack | TypeScript full-stack, TanStack Start, Bun | One language for UI, API, jobs and the demo. |
| Media | Own engine, Immich as the reference | Files stay in normal folders. The app adds an index and derivatives. |
| Visibility | Private, plus accounts for family and friends | Per-item permissions from day one. No public signup. |
| Notes | Markdown files (Obsidian-compatible) | The vault folder is the source of truth. Obsidian can open it directly. |
| Data sources | External HDDs and PC folders, Google Photos and Drive, phones | Three importers: folder scan, Takeout parser, phone inbox. |
| Key feature | Citations that open a book at the exact page and paragraph | Book, edition and author pages. A built-in PDF reader. |

## Hardware and storage

Build a small server instead of buying a Synology or QNAP. Off-the-shelf NAS units have weak CPUs, and this app needs CPU for thumbnails, video previews and OCR. A self-built box also gives full control of Docker and the OS.

| Part | Recommendation | Reason |
| --- | --- | --- |
| CPU | Intel Core i3 or i5, 12th gen or newer, not an F model | The iGPU (Quick Sync) does H.264 and HEVC transcoding with low power. |
| RAM | 32 GB | ZFS uses RAM as cache. Image and OCR workers run in parallel. |
| Fast disks | 2 x NVMe SSD, 1 TB each, mirrored | OS, database, thumbnails and previews. |
| Bulk disks | 4 x CMR NAS HDD, 8 to 12 TB each, as 2 mirrored pairs | Two mirrors survive one failed disk per pair. Expand two disks at a time. Do not use SMR disks with ZFS. |
| Power | Online (double-conversion) UPS + NUT | Load shedding is frequent. NUT shuts the server down cleanly before the battery is empty. |
| OS | Debian stable + OpenZFS + Docker Compose | Full control for a custom app. TrueNAS SCALE is the easier alternative if he prefers a web UI. |

### Disk layout

The app reads and indexes these folders. It never moves originals into a private format.

```
/tank/originals/archive/<source>/    old HDD and Takeout imports, folders kept as they were
/tank/originals/photos/YYYY/MM/      new phone photos and videos
/tank/library/books/<author>/<title>/   PDFs and EPUBs
/tank/vault/                         markdown notes (the wiki)
/tank/drive/                         general files (the "drive")
/tank/inbox/                         phone sync and uploads land here
/fast/db/app.sqlite                  index, users, citations
/fast/derived/                       thumbnails, previews, OCR text
```

Rule: everything under `/fast/derived/` is rebuildable from `/tank` and the database. Back up `/tank` and `/fast/db`. Do not back up `/fast/derived`.

### Backup rules

A ZFS snapshot is an undo button, not a backup. The plan needs three layers.

1. Take ZFS snapshots with `sanoid`: hourly for 2 days, daily for 30 days, monthly for 12 months.
2. Keep a local backup on a second disk set or a second machine. Use `zfs send` or `restic`. Disconnect it when idle.
3. Keep an encrypted offsite copy (`restic` or Kopia to Backblaze B2 or similar) for tier A data only.
4. Stream the SQLite database continuously with Litestream to the offsite bucket.
5. Restore one random folder every month. An untested backup does not count.

Split the data into two tiers. Tier A is irreplaceable: personal photos and videos, the vault, the database. Tier B can be found again: downloaded memes, movies, books with other copies. Tier A gets all three layers. Tier B gets layers 1 and 2. Home upload speed limits the first offsite copy to weeks, so upload the vault and database first, then personal photos.

## Citation system

This is the feature no off-the-shelf app gives him, so it gets built first. A citation in an article points to one passage in one specific file. A click opens the built-in reader at that page and highlights the passage. Author and book pages collect every citation automatically, the way Wikipedia links authors and books.

### Data model

| Entity | What it holds | Example |
| --- | --- | --- |
| Person | Name variants (Latin and Bangla script), roles, a bio note in the vault, external ids | Daniel Kahneman |
| Work | The book as an idea: title, year, people with roles (author, translator, editor) | Thinking, Fast and Slow |
| Edition | One concrete file: ISBN, publisher, language, file hash, page-label map | 2011 FSG hardcover PDF |
| Anchor | One passage in an edition: page index, printed page label, quoted text with prefix and suffix, highlight boxes, short id | `a7f3k2` on page 142 |
| Citation | A link from a note to a work, a page or an anchor. The indexer creates it from the markdown. | `notes/heuristics.md` to `a7f3k2` |

Citations point to an edition, not to a work, because page numbers change between editions.

### Citation syntax

Use Pandoc citation syntax so the files stay readable in Obsidian, Pandoc and Zotero workflows:

- `[@kahneman2011]` cites the work.
- `[@kahneman2011, p. 142]` cites a page.
- `[@kahneman2011#a7f3k2]` cites one anchored passage. Pandoc allows `#` inside a citekey, so the file stays valid Pandoc markdown.

### The cite flow

1. Open the edition in the reader.
2. Select the passage.
3. Click **Cite**. The app saves an anchor and copies `[@kahneman2011#a7f3k2]`.
4. Paste the citekey into the article.
5. When the article is shown, the citekey renders as "Kahneman 2011, p. 142, ¶3". A hover card shows the quoted text.
6. A click opens `/read/<edition>?a=a7f3k2`. The reader jumps to the page, scrolls to the passage and flashes the highlight.

The link also works in reverse. The reader shows a margin marker on every passage that a note cites, with links back to those notes.

### How anchors survive

PDFs have no paragraphs, only positioned text runs. The paragraph number (¶3) is computed from line gaps and is for display only. The stored truth is the quoted text with its prefix and suffix, the W3C Web Annotation `TextQuoteSelector` model that Hypothesis uses. To resolve an anchor, the reader:

1. Tries the stored page and character position.
2. If the text does not match, searches for the quote on the pages 2 before and 2 after.
3. If that fails, does a fuzzy search of the whole document.
4. If that fails, marks the anchor as orphaned and lists it for manual repair.

This keeps citations alive when he replaces a scan with a better copy or runs OCR again.

### Author and book pages

Each person and work gets a generated page plus an optional hand-written note from the vault. The page lists works, editions, all highlights, and every note that cites them. Metadata comes from Open Library (by ISBN) and Wikidata (for people). Many Bangla books are missing from both, so the edit form must make manual entry fast.

### PDF reader

Build the reader on `pdfjs-dist` (PDF.js). It needs virtual page rendering for 800-page books, outline and thumbnails, full-text search, a highlight layer, printed page labels (roman numerals in front matter), a saved reading position per user, and a dark mode. Study the Zotero reader for UX. Its code is AGPL, so copy ideas, not code, unless the project accepts AGPL.

Security: PDF.js versions before 4.2.67 allow script execution from a malicious PDF (CVE-2024-4367). Pin a current version and set `isEvalSupported: false`.

### Scanned and Bangla PDFs

A scanned PDF has no text layer, so it has nothing to anchor or search. A background job runs OCRmyPDF with Tesseract (`-l ben+eng`) and stores the result under `/fast/derived/`. The original file stays untouched.

Many Bangla PDFs have a second problem. They use legacy Bijoy-encoded fonts (SutonnyMJ and similar). The text layer exists, but it extracts as Latin garbage. Detection rule: if a Bangla book's extracted text has almost no characters in the Unicode Bengali block (U+0980 to U+09FF), run OCR with `--force-ocr`. Tesseract's Bangla accuracy is moderate. The fuzzy anchor search above absorbs most of the errors.

EPUB support comes later, with foliate-js and EPUB CFI anchors.

## Wiki and writing

The vault is a normal folder of `.md` files. The app reads it, indexes it and writes to it. Obsidian on his laptop can open the same folder through Syncthing, so he can write offline.

### Vault structure and frontmatter

```
vault/notes/      wiki pages and articles
vault/people/     optional hand-written notes for author pages
vault/works/      optional reading notes per book
vault/journal/    dated entries
vault/posts/      blog posts
```

```yaml
---
title: Heuristics and biases
type: post            # note | post | journal
visibility: family    # private | family | friends | users
tags: [psychology]
aliases: [System 1]
---
```

### Links, embeds and citations

- `[[Heuristics and biases]]` and `[[Heuristics and biases#Anchoring]]` link notes. Backlinks are automatic.
- `![[diagram.png]]` embeds a file from the vault.
- `![](media:<id>)` embeds a photo or video from the media library. This renders only in the app. Obsidian shows it as a plain link, which is an acceptable trade-off.
- `[@citekey#anchor]` cites a passage, as described in the citation section.

### Indexer and editor

A file watcher (`@parcel/watcher`) sends changed files to the indexer. The indexer parses them with unified and remark (`remark-frontmatter`, `remark-gfm`, plus custom wikilink and citation plugins). It writes notes, links, citations and an FTS5 search index to SQLite. It also stores the rendered HTML, so a page view does no markdown work.

The web editor is CodeMirror 6 with live preview, the same editor family Obsidian uses. Typing `[[` suggests notes. Typing `[@` suggests works and recent anchors.

### Conflicts and history

The web editor saves with the file hash it loaded. If the file on disk has a different hash, the app writes a conflict copy and shows a diff. It does not overwrite. A job commits the vault to a local git repository every 10 minutes. This gives full version history and a simple undo for deleted notes.

### Blogging

A blog post is a note with `type: post`. The blog index lists posts that the current viewer is allowed to see. A public blog is not in scope now. If he wants one later, a static export of `visibility: public` notes to Cloudflare Pages is a small addition.

## Media engine

The engine adds an index and derivatives next to the files. It never renames or moves an original without a user action. Immich is the design reference for every step below.

### Pipeline per file

1. Scan: walk the folders and record path, size and modified time.
2. Hash: compute a full-content hash (BLAKE3) for exact duplicates. Hash again only when size or modified time changes. The first pass over a few TB takes hours, so it runs as a background job.
3. Read metadata: capture date, GPS, camera and orientation with `exiftool-vendored`. Read duration and codecs with `ffprobe`.
4. Make image derivatives with `sharp` (libvips): a 250 px WebP thumbnail and a 1440 px preview. The prebuilt `sharp` binaries do not decode HEIC. Use a system libvips with libheif, or convert HEIC with `heif-dec` first.
5. Make video derivatives with `ffmpeg`: a poster frame and a short hover preview.
6. Prepare playback. MP4 with H.264 and AAC plays from the original with HTTP range requests. Other formats (HEVC, MKV, AVI, old 3GP) get a 1080p H.264 copy encoded on the iGPU with `h264_qsv`.
7. Compute a perceptual hash for near-duplicates, such as the same meme saved five times at different sizes. Show these as groups for review. Never auto-delete.
8. Write the result to SQLite. The timeline sorts by capture date, then by file date.

Jobs live in a SQLite table with status, attempt count and a lease time. Workers run at low OS priority so the UI stays fast during the first big import.

### Importers

| Source | Method | Watch out for |
| --- | --- | --- |
| External HDDs, PC folders | Copy with `rsync -a` to `/tank/originals/archive/<source>/`, then verify the hashes | Keep the source HDD untouched until the backup of the new copy exists. |
| Google Photos | Google Takeout in 50 GB zip parts, then a Takeout importer | The capture date is in JSON sidecar files, not in the image. Takeout shortens long file names, adds `-edited` copies and repeats files in album folders. Study `immich-go`, which handles these cases. |
| Google Drive | Takeout, or `rclone copy` to `/tank/drive/` | Google Docs files export as Office formats. Keep both if unsure. |
| Android phones | Syncthing: phone camera folder to `/tank/inbox/<user>/` | The app files new items under `photos/YYYY/MM/`. Delete from the phone only after the offsite backup has the file. |
| iPhones | PhotoSync or Möbius Sync to the inbox | Syncthing has no official iOS app. |

### What users can do

Views: timeline, folders, albums and trash. Actions: rename, move, fix a wrong date, rotate, add to album, delete and download. Delete moves an item to a trash folder for 30 days. ZFS snapshots are the second safety net. Edits such as rotate and crop are stored as metadata. The original file stays unchanged, and an export writes the edited copy. Albums and folders download as a zip stream, so a 20 GB album needs no temporary disk space.

### Later

Semantic search ("photos of rain at night") with a CLIP model, and face grouping. Immich runs both through ONNX models in a separate ML service. The same design fits here: a small worker that uses `onnxruntime-node`, or a Python sidecar.

## Users, sharing and security

Family accounts make this a multi-user system. Permission checks go in from the first commit, because retrofitting them later means auditing every route.

### Accounts

Use Better Auth. It is TypeScript, has a Drizzle adapter, and has passkey and TOTP plugins. There is no signup page. The owner creates invite links. Roles are `owner` and `member`. Groups such as `family` and `friends` hold members.

### Permission model

- Every note, edition, media item, album and folder has an owner and a visibility: `private`, `family`, `friends` or `users`.
- An album or folder can also be shared with named users.
- Children inherit the folder's visibility unless they set their own.
- One function, `canView(user, item)`, lives in `packages/core`. Every server function and every file route calls it.
- The server never serves files from a static path. The route `/f/<id>` checks the permission, then streams the file with range support. Thumbnails go through the same check, because a thumbnail shows the photo.
- Book files stay `private` by default, even when the notes that cite them are shared. Family sees the quote and the citation, not a download of a copyrighted PDF.
- Downloads by non-owners have GPS data removed by default.

### Remote access

Use Tailscale. Open no ports on the router. Many Bangladeshi ISPs use CGNAT, which blocks port forwarding anyway. Tailscale works through CGNAT and falls back to a relay when a direct path fails. Serve HTTPS on the tailnet name with `tailscale serve`, or with Caddy and a Tailscale certificate.

For family members, check the current user limit of the Tailscale free plan. If the family is larger than the limit, share the server node into their own tailnets, or run Headscale. Do not route the media library through a Cloudflare Tunnel. The free plan limits request bodies to 100 MB, and Cloudflare's terms restrict video-heavy traffic on the free CDN.

### Hardening checklist

- [ ] Run containers as non-root. Mount originals read-only in every container except the importer.
- [ ] Run `ffmpeg`, libvips and OCR jobs in a worker container with no network. These tools parse untrusted files.
- [ ] Detect file type from magic bytes, not the extension. Serve SVG and HTML uploads as downloads only.
- [ ] Sanitize rendered markdown with `rehype-sanitize`. Family members write notes too, so treat note HTML as untrusted.
- [ ] Set a strict Content Security Policy.
- [ ] Rate-limit login. Require a passkey or TOTP for the owner account.
- [ ] Keep an audit log of views, downloads, shares and deletes.
- [ ] Encrypt backups. Store the key offline. Use an append-only key or object lock for the offsite bucket, so ransomware on the server cannot delete old backups.
- [ ] Turn on `unattended-upgrades` for Debian and Renovate for npm dependencies.

## Cloudflare demo

The demo runs the real app on Workers with sample data. It never holds real personal files. TanStack Start has an official Cloudflare Workers target through `@cloudflare/vite-plugin`, so the UI and server functions deploy unchanged. The parts below differ.

| Concern | Home server | Demo on Cloudflare | Design consequence |
| --- | --- | --- | --- |
| Runtime | Bun | Workers (V8 isolates, not Bun) | Keep `bun:sqlite`, `Bun.file` and `Bun.spawn` behind adapters. |
| Database | SQLite file through `bun:sqlite` | D1 (SQLite, with FTS5) | Drizzle supports both drivers, so one schema and one set of migrations. |
| Files | ZFS folders | R2 (10 GB free storage, no egress fees) | A `BlobStore` interface with a local and an R2 implementation. |
| Thumbnails, video, OCR | Bun workers with `sharp`, `ffmpeg`, OCRmyPDF | Not possible on Workers | Run the home pipeline on the sample set locally. Upload the originals, derivatives and a database seed. |
| CPU per request | No limit | 10 ms on the free plan | Store rendered HTML at write time. The browser renders PDFs. |
| Auth | Invites, passkeys | A shared demo account | Reset the demo data every night with a Cron Trigger. Disable uploads. Add Turnstile to the login form. |

Sample data: public-domain books from Project Gutenberg and the Internet Archive, and public-domain images from Wikimedia Commons. Include one scanned Bangla book, for example a Rabindranath Tagore title, to show OCR and anchored citations in Bangla.

Check the current free-plan limits on the Cloudflare pricing pages before launch. The numbers above are from memory.

## Stack and repo layout

Use one Bun workspace monorepo. Shared packages contain no runtime-specific imports. CI builds the Workers target on every push, so a stray `bun:` import fails the build before it reaches the demo.

```
apps/web            TanStack Start app: routes, UI, server functions
apps/worker         Bun job runner: scan, hash, thumbnails, video, OCR, index (home only)
packages/core       domain types, canView(), citekey parser, anchor resolver
packages/db         Drizzle schema, migrations, bun:sqlite and D1 drivers
packages/storage    BlobStore interface: LocalFsStore, R2Store
packages/markdown   remark and rehype plugins: wikilinks, citations, media embeds
packages/reader     PDF.js reader, highlight layer, anchor create and resolve
deploy/home         docker-compose.yml, Caddy, sanoid, restic, Litestream
deploy/cloudflare   wrangler config, demo seed script, nightly reset
```

| Concern | Library or tool | Reference app to study |
| --- | --- | --- |
| App framework | TanStack Start, Router, Query, Virtual | |
| UI | Tailwind CSS + shadcn/ui | |
| Database | Drizzle ORM, SQLite, D1, FTS5 | |
| Auth | Better Auth (passkeys, TOTP) | |
| Markdown | unified, remark, rehype, `rehype-sanitize` | Obsidian, Quartz |
| Editor | CodeMirror 6 | Obsidian, SilverBullet |
| PDF reader | `pdfjs-dist` | Zotero reader |
| Anchoring | Own code on the `TextQuoteSelector` model | Hypothesis client |
| Images | `sharp` (libvips) | Immich |
| Video | `ffmpeg`, `ffprobe` with Quick Sync | Immich, Jellyfin |
| Metadata | `exiftool-vendored` | Immich, PhotoPrism |
| OCR | OCRmyPDF + Tesseract (`ben`, `eng`) | Paperless-ngx |
| Uploads | tus protocol (resumable uploads) | Nextcloud, Seafile |
| Takeout import | Own importer | `immich-go` |
| Tests | `bun test`, Playwright | |

## Architecture

All devices reach one home server over Tailscale. The demo runs the same app.

```mermaid
flowchart TB
    browsers["Browsers<br/>family PCs, laptops"]
    phones["Phones<br/>Syncthing to inbox"]
    obsidian["Obsidian<br/>vault via Syncthing"]
    visitors["Demo visitors<br/>public URL, Turnstile"]

    subgraph home["Home server: Debian, ZFS, Docker"]
        proxy["HTTPS proxy<br/>tailscale serve or Caddy, TLS"]
        app["Web app: TanStack Start on Bun<br/>UI, server functions, canView() checks<br/>files served only via /f/&lt;id&gt;"]
        workers["Job workers (Bun)<br/>scan, hash, EXIF, thumbnails<br/>ffmpeg, OCRmyPDF, indexer<br/>no network access"]
        sqlite["SQLite on NVMe<br/>index, users, citations<br/>FTS5 search, job queue<br/>Litestream to offsite"]
        tank["/tank: ZFS mirrors<br/>originals, library, vault, drive, inbox"]
        fast["/fast: NVMe mirror<br/>thumbnails, previews<br/>OCR text, database file"]
    end

    subgraph cf["Cloudflare demo"]
        cfworkers["Workers<br/>same web app build<br/>free-tier limits"]
        cfstore["D1 + R2<br/>sample books, images<br/>pre-made thumbnails<br/>reset every night"]
    end

    backups["Backups<br/>sanoid snapshots, local restic copy,<br/>encrypted offsite copy for tier A"]

    browsers -- Tailscale --> home
    phones --> home
    obsidian --> home
    visitors -- HTTPS --> cf
    proxy --> app
    app --> sqlite
    workers --> sqlite
    workers -- reads originals --> tank
    sqlite --> fast
    app -. same code .- cfworkers
    cfworkers --> cfstore
    home --> backups
```

No router port is open. Family devices reach the server only through Tailscale. Workers read the originals and write derived files and index rows. The web app serves every file through the permission-checked route. The dotted line marks the same web app build that runs on Cloudflare Workers.

## Roadmap

Make the data safe first, ship citations by week 18, media after. The week counts are estimates for one person at 10 to 15 hours a week. Do not start a phase until the gate above it passes. Phase 0 comes before any code because a bug in a media importer must never touch the only copy of a photo.

| Phase | Weeks | Scope | Exit gate |
| --- | --- | --- | --- |
| 0. Foundation | 1 to 3 | Build the server, ZFS mirrors, UPS with NUT, Tailscale, snapshots and backups. Copy every HDD into `/tank/originals/archive` and verify the hashes. | All sources copied, hashes match, one restore test passed. |
| 1. Skeleton | 4 to 6 | Bun monorepo, TanStack Start, Drizzle with SQLite and D1, Better Auth invites, `canView()`, `BlobStore`. CI builds the Workers target. The demo deploys on every push to main. | Demo URL live, and one family member signs in over Tailscale. |
| 2. Vault and wiki | 7 to 10 | Indexer, CodeMirror editor, wikilinks, backlinks, FTS5 search, git history, conflict copies, blog index. Media stays a plain read-only file browser in this phase. | He writes in it every day for two weeks. |
| **3. Library and citations** | **11 to 18** | Person, work, edition and anchor model. PDF reader, cite flow, hover cards, author and book pages. OCR jobs with Bangla support, Bijoy detection, anchor repair list. | 20 books in, one article with 10 anchored citations, all still resolve after OCR runs again. |
| 4. Media engine | 19 to 28 | Scan, hash, metadata, thumbnails, video previews, timeline, albums, sharing, trash, zip download. Importers for HDD archives, Google Takeout and the phone inbox. | The whole archive is indexed, and new phone photos arrive without Google Photos. |
| 5. Drive and the all-seeing eye | 29 onward | Drive UI with resumable uploads. One search box over notes, books, media and files. One timeline. Later: CLIP semantic search, face groups, EPUB reader, graph view. | None. Ongoing. |

## Risks and open questions

The biggest risk is scope. A custom wiki, reader, drive and photo engine is several years of hobby work. The files-first design limits the damage. If the app stalls at any phase, the data is still plain folders and markdown that any tool can open.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Scope grows without end | Nothing ships | Each phase has an exit gate. Media stays a plain file browser until phase 4. |
| Data loss during migration | Years of photos gone | Do not wipe any source HDD until the hashes match and the offsite copy is complete. |
| Bijoy-encoded or poor scans of Bangla books | Search and citations fail | Forced OCR, fuzzy anchor search, and a manual repair list for orphaned anchors. |
| HEVC and odd video formats | Videos do not play on some browsers | H.264 preview copies made on the iGPU. |
| One server at home | Offline during long power or internet cuts | UPS for short cuts. The offsite backup protects the data, not uptime. Accept this for a family archive. |
| Sharing book PDFs with others | Copyright exposure | Book files stay private by default. Only quotes and citations are shared. |
| Tailscale free-plan limits | Not all family members can connect | Node sharing or Headscale. |

### Questions for him

- [ ] Which project name does he pick?
- [ ] How many family and friends will have accounts? Do any of them use iPhones?
- [ ] How many TB per source (HDDs, Google, phones)? This sets the disk size.
- [ ] How many hours per week can he give this? The roadmap assumes 10 to 15.
- [ ] Does he want a public blog later? It changes nothing now, but it decides the export format.
- [ ] Which reference manager, if any, does he use today? A Zotero or BibTeX import would seed the library fast.
