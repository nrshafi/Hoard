import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { canEdit,canView,slugify,type NoteType,type Visibility } from '@hoard/core';
import {
asc,
desc,
eq,
getBacklinks,
getNoteByPath,
getNoteBySlug,
inArray,
listNotes,
schema
} from '@hoard/db';
import { parseNote,renderNote,type Heading } from '@hoard/markdown';
import { safeJoin } from '@hoard/storage';
import { indexFile } from '@hoard/worker';
import { z } from 'zod';
import { getServerContext,requireViewer } from './context';
import { visibleWorkIdsFor } from './work-visibility';
import {
VALID_VISIBILITIES,
VALID_TYPES,
sha256Hex,
validateVaultNotePath,
isAllowedNewNoteFolder,computeLineDiff,extractHeadingsFromHtml,
makeExcerpt,
ensureFrontmatterOwner,
StaleWriteError,withPathLock,
writeConflictCopy,
writeFileAtomic,
normalizeSlugInput,
lookupUserEmail,
previewRenderContext,
visibleEditionsAndWorks
} from './notes-core';
import type {
NoteRefSummary,
PostSummary,
CitedWorkSummary,
NoteDetail,
NoteSource,
SaveNoteResult,
SuggestionItem
} from './notes-core';
export type {
  DiffLine,
  NoteRefSummary,
  PostSummary,
  CitedWorkSummary,
  NoteDetail,
  NoteSource,
  SaveNoteResult,
  SuggestionItem,
} from './notes-core';

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

export const getNote = createServerFn({ method: 'GET' })
  .validator(z.object({ slug: z.string().min(1).max(400) }))
  .handler(async ({ data }): Promise<NoteDetail> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const slug = normalizeSlugInput(data.slug);
    if (!slug) throw notFound();

    const note = getNoteBySlug(db, slug);
    if (!note || !canView(viewer, note)) throw notFound();

    const owner = db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.id, note.ownerId)).get();
    const backlinks = getBacklinks(db, note.id)
      .filter((b) => canView(viewer, b))
      .map((b) => ({ id: b.id, slug: b.slug, title: b.title, type: b.type }));

    const citeRows = db
      .select({ citekey: schema.citations.citekey, workId: schema.citations.workId })
      .from(schema.citations)
      .where(eq(schema.citations.noteId, note.id))
      .all();

    const seenCitekeys = new Set<string>();
    const uniqueCiteRows: { citekey: string; workId: string | null }[] = [];
    for (const row of citeRows) {
      if (seenCitekeys.has(row.citekey)) continue;
      seenCitekeys.add(row.citekey);
      uniqueCiteRows.push(row);
    }

    const workIds = uniqueCiteRows.map((r) => r.workId).filter((id): id is string => Boolean(id));
    const citekeys = uniqueCiteRows.map((r) => r.citekey);
    const workById = new Map<string, typeof schema.works.$inferSelect>();
    const workByKey = new Map<string, typeof schema.works.$inferSelect>();

    if (workIds.length > 0) {
      for (const w of db.select().from(schema.works).where(inArray(schema.works.id, workIds)).all()) {
        workById.set(w.id, w);
        workByKey.set(w.citekey, w);
      }
    }
    if (citekeys.length > 0) {
      for (const w of db.select().from(schema.works).where(inArray(schema.works.citekey, citekeys)).all()) {
        workById.set(w.id, w);
        workByKey.set(w.citekey, w);
      }
    }

    const matchedWorkIds = Array.from(workById.keys());
    const authorsByWork = new Map<string, string[]>();
    if (matchedWorkIds.length > 0) {
      const peopleRows = db
        .select({
          workId: schema.workPeople.workId,
          role: schema.workPeople.role,
          name: schema.people.name,
        })
        .from(schema.workPeople)
        .innerJoin(schema.people, eq(schema.people.id, schema.workPeople.personId))
        .where(inArray(schema.workPeople.workId, matchedWorkIds))
        .orderBy(asc(schema.workPeople.position), asc(schema.people.name))
        .all();
      for (const p of peopleRows) {
        if (p.role !== 'author') continue;
        const list = authorsByWork.get(p.workId);
        if (list) list.push(p.name);
        else authorsByWork.set(p.workId, [p.name]);
      }
    }

    const citedWorks: CitedWorkSummary[] = uniqueCiteRows.map((row) => {
      const w = (row.workId ? workById.get(row.workId) : undefined) ?? workByKey.get(row.citekey);
      if (!w) {
        return { citekey: row.citekey, title: null, year: null, authors: [], exists: false };
      }
      return {
        citekey: w.citekey,
        title: w.title,
        year: w.year,
        authors: authorsByWork.get(w.id) ?? [],
        exists: true,
      };
    });

    const fmDate = typeof note.frontmatter?.date === 'string' ? note.frontmatter.date : null;

    return {
      id: note.id,
      path: note.path,
      slug: note.slug,
      title: note.title,
      html: note.html,
      tags: note.tags,
      type: note.type,
      visibility: note.visibility,
      ownerName: owner?.name ?? 'Unknown',
      updated: note.mtime,
      date: fmDate,
      backlinks,
      citedWorks,
      headings: extractHeadingsFromHtml(note.html),
      canEdit: canEdit(viewer, note),
    };
  });

export const getNoteSource = createServerFn({ method: 'GET' })
  .validator(z.object({ slug: z.string().min(1).max(400) }))
  .handler(async ({ data }): Promise<NoteSource> => {
    const viewer = await requireViewer();
    const { db, paths } = getServerContext();
    const slug = normalizeSlugInput(data.slug);
    if (!slug) throw notFound();

    const note = getNoteBySlug(db, slug);
    if (!note || !canView(viewer, note)) throw notFound();
    if (!canEdit(viewer, note)) throw new Response('Forbidden', { status: 403 });

    const { absPath } = validateVaultNotePath(note.path, paths.vault);
    if (!existsSync(absPath)) throw notFound();

    const bytes = await readFile(absPath);
    const hash = sha256Hex(bytes);
    const content = new TextDecoder().decode(bytes);
    return {
      path: note.path,
      slug: note.slug,
      title: note.title,
      content,
      hash,
    };
  });

export const saveNote = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      path: z.string().min(1).max(400),
      content: z.string().max(2_000_000),
      baseHash: z.string().nullable().optional(),
    }),
  )
  .handler(async ({ data }): Promise<SaveNoteResult> => {
    const viewer = await requireViewer();
    const { db, paths } = getServerContext();
    const { relPath, absPath } = validateVaultNotePath(data.path, paths.vault);

    const existingRow = getNoteByPath(db, relPath);
    const existsOnDisk = existsSync(absPath);
    const viewerEmail = lookupUserEmail(db, viewer.id);

    if (existingRow) {
      if (!canView(viewer, existingRow)) {
        throw new Response('Forbidden', { status: 403 });
      }
      if (!canEdit(viewer, existingRow)) {
        throw new Response('Forbidden', { status: 403 });
      }
    } else if (existsOnDisk) {
      // Unindexed file already on disk: only owner or matching frontmatter owner can touch it.
      const diskParsed = parseNote(await readFile(absPath, 'utf8'));
      const diskOwnerEmail = typeof diskParsed.frontmatter.owner === 'string' ? diskParsed.frontmatter.owner : null;
      const matchesEmail = Boolean(viewerEmail && diskOwnerEmail && diskOwnerEmail.toLowerCase() === viewerEmail.toLowerCase());
      if (viewer.role !== 'owner' && !matchesEmail) {
        throw new Response('Forbidden', { status: 403 });
      }
    } else {
      // Brand new file.
      if (viewer.role !== 'owner' && !isAllowedNewNoteFolder(relPath)) {
        throw new Response('Members may only create notes under notes/, journal/, or posts/.', { status: 403 });
      }
    }

    // Members cannot assign another user as owner in frontmatter.
    const parsedIncoming = parseNote(data.content);
    if (
      viewer.role !== 'owner' &&
      typeof parsedIncoming.frontmatter.owner === 'string' &&
      viewerEmail &&
      parsedIncoming.frontmatter.owner.toLowerCase() !== viewerEmail.toLowerCase()
    ) {
      throw new Response('Only the archive owner can set a different note owner.', { status: 403 });
    }

    // Saves of one path are serialised in this process; the on-disk hash is checked under the lock and once more
    // right before the rename (see writeFileAtomic) to narrow the window for writers outside this process.
    return withPathLock(relPath, async (): Promise<SaveNoteResult> => {
      const conflictFor = async (diskBytes: Uint8Array): Promise<SaveNoteResult> => {
        const conflictPath = await writeConflictCopy(paths.vault, relPath, data.content);
        return {
          conflict: true,
          conflictPath,
          diff: computeLineDiff(new TextDecoder().decode(diskBytes), data.content),
        };
      };

      const diskBytes = await readFile(absPath).catch(() => null);
      const diskHash = diskBytes ? sha256Hex(diskBytes) : null;
      if (diskBytes && diskHash !== (data.baseHash ?? null)) return conflictFor(diskBytes);

      let finalContent = data.content;
      if (!existingRow && !diskBytes && viewerEmail) {
        finalContent = ensureFrontmatterOwner(finalContent, viewerEmail);
      }

      try {
        await writeFileAtomic(absPath, finalContent, { expectedHash: diskHash });
      } catch (err) {
        if (!(err instanceof StaleWriteError)) throw err;
        const current = await readFile(absPath).catch(() => new Uint8Array());
        return conflictFor(current);
      }
      const hash = sha256Hex(Buffer.from(finalContent, 'utf8'));

      await indexFile(db, paths.vault, relPath, {
        force: true,
        defaultOwnerId: existingRow?.ownerId ?? viewer.id,
      });

      const indexed = getNoteByPath(db, relPath);
      return {
        conflict: false,
        path: relPath,
        slug: indexed?.slug ?? relPath.slice(0, -3),
        hash,
      };
    });
  });

export const createNote = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      title: z.string().trim().min(1).max(200),
      folder: z.enum(['notes', 'journal', 'posts']).default('notes'),
      type: z.enum(['note', 'post', 'journal']).optional(),
      visibility: z.enum(['private', 'family', 'friends', 'users']).default('private'),
    }),
  )
  .handler(async ({ data }): Promise<{ path: string; slug: string }> => {
    const viewer = await requireViewer();
    const { db, paths } = getServerContext();
    const viewerEmail = lookupUserEmail(db, viewer.id);

    const baseSlug = slugify(data.title) || 'untitled';
    let relPath = `${data.folder}/${baseSlug}.md`;
    let absPath = safeJoin(paths.vault, relPath);
    let counter = 2;
    while (existsSync(absPath) || getNoteByPath(db, relPath)) {
      relPath = `${data.folder}/${baseSlug}-${counter}.md`;
      absPath = safeJoin(paths.vault, relPath);
      counter++;
    }

    const noteType: NoteType =
      data.type && VALID_TYPES.has(data.type)
        ? data.type
        : data.folder === 'posts'
          ? 'post'
          : data.folder === 'journal'
            ? 'journal'
            : 'note';
    const visibility: Visibility = VALID_VISIBILITIES.has(data.visibility) ? data.visibility : 'private';

    const fmLines = [
      '---',
      `title: ${JSON.stringify(data.title)}`,
      `type: ${noteType}`,
      `visibility: ${visibility}`,
    ];
    if (viewerEmail) fmLines.push(`owner: ${JSON.stringify(viewerEmail)}`);
    if (noteType === 'post' || noteType === 'journal') {
      fmLines.push(`date: ${JSON.stringify(new Date().toISOString().slice(0, 10))}`);
    }
    fmLines.push('---', '', `# ${data.title}`, '', '');
    const content = fmLines.join('\n');

    await writeFileAtomic(absPath, content, { expectedHash: null });
    await indexFile(db, paths.vault, relPath, { force: true, defaultOwnerId: viewer.id });

    return {
      path: relPath,
      slug: relPath.slice(0, -3),
    };
  });

export const previewNote = createServerFn({ method: 'POST' })
  .validator(z.object({ content: z.string().max(2_000_000), path: z.string().max(400).optional() }))
  .handler(
    async ({
      data,
    }): Promise<{ html: string; title: string; headings: Heading[]; frontmatterError: string | null }> => {
      const viewer = await requireViewer();
      const { db, paths } = getServerContext();
      const ctx = previewRenderContext(db, viewer, data.content, paths.vault);
      const fallbackTitle = data.path ? basename(data.path, '.md') : 'Preview';
      const rendered = await renderNote(data.content, ctx, { fallbackTitle });
      return {
        html: rendered.html,
        title: rendered.title,
        headings: rendered.headings,
        frontmatterError: rendered.frontmatterError ?? null,
      };
    },
  );

export const suggest = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      kind: z.enum(['note', 'cite']),
      q: z.string().max(200).default(''),
    }),
  )
  .handler(async ({ data }): Promise<SuggestionItem[]> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const needle = data.q.trim().toLowerCase();

    if (data.kind === 'note') {
      const rows = db
        .select({
          slug: schema.notes.slug,
          title: schema.notes.title,
          aliases: schema.notes.aliases,
          type: schema.notes.type,
          visibility: schema.notes.visibility,
          ownerId: schema.notes.ownerId,
          mtime: schema.notes.mtime,
        })
        .from(schema.notes)
        .orderBy(desc(schema.notes.mtime), asc(schema.notes.title))
        .all();

      const out: SuggestionItem[] = [];
      for (const n of rows) {
        if (!canView(viewer, n)) continue;
        const matchedAlias = needle ? n.aliases.find((a) => a.toLowerCase().includes(needle)) : undefined;
        const matches =
          !needle ||
          n.title.toLowerCase().includes(needle) ||
          n.slug.toLowerCase().includes(needle) ||
          Boolean(matchedAlias);
        if (!matches) continue;
        out.push({
          insertText: n.title,
          label: n.title,
          detail: matchedAlias ? `${n.slug} · alias: ${matchedAlias}` : n.slug,
          badge: n.type,
        });
        if (out.length >= 25) break;
      }
      return out;
    }

    // kind === 'cite'
    const { visibleEditions } = visibleEditionsAndWorks(db, viewer);
    const works = db.select().from(schema.works).orderBy(asc(schema.works.citekey)).all();
    const visibleWorkIds = visibleWorkIdsFor(db, viewer);

    const workById = new Map(works.map((w) => [w.id, w]));
    const out: SuggestionItem[] = [];

    for (const w of works) {
      if (!visibleWorkIds.has(w.id)) continue;
      const matches = !needle || w.citekey.toLowerCase().includes(needle) || w.title.toLowerCase().includes(needle);
      if (!matches) continue;
      out.push({
        insertText: w.citekey,
        label: `@${w.citekey}`,
        detail: w.year ? `${w.title} (${w.year})` : w.title,
        badge: 'work',
      });
      if (out.length >= 15) break;
    }

    const anchorRows = db
      .select()
      .from(schema.anchors)
      .orderBy(desc(schema.anchors.createdAt))
      .limit(150)
      .all();

    let anchorCount = 0;
    for (const a of anchorRows) {
      const edition = visibleEditions.get(a.editionId);
      if (!edition) continue;
      const work = workById.get(edition.workId);
      if (!work) continue;
      const keyAnchor = `${work.citekey}#${a.id}`;
      const matches =
        !needle ||
        keyAnchor.toLowerCase().includes(needle) ||
        work.title.toLowerCase().includes(needle) ||
        a.exact.toLowerCase().includes(needle);
      if (!matches) continue;
      const pageLabel = a.pageLabel ?? edition.pageLabels?.[a.pageIndex] ?? String(a.pageIndex + 1);
      out.push({
        insertText: keyAnchor,
        label: `@${keyAnchor}`,
        detail: `p. ${pageLabel} · ${makeExcerpt(a.exact, 80)}`,
        badge: 'anchor',
      });
      anchorCount++;
      if (anchorCount >= 20) break;
    }

    return out;
  });

export const listRecentNotes = createServerFn({ method: 'GET' })
  .validator(z.object({ limit: z.number().int().min(1).max(100).default(20) }).optional())
  .handler(async ({ data }): Promise<NoteRefSummary[]> => {
    const viewer = await requireViewer();
    const { db } = getServerContext();
    const limit = data?.limit ?? 20;
    const out: NoteRefSummary[] = [];
    let offset = 0;
    const batchSize = Math.max(limit * 3, 60);

    while (out.length < limit) {
      const batch = listNotes(db, { limit: batchSize, offset });
      if (batch.length === 0) break;
      for (const n of batch) {
        if (!canView(viewer, n)) continue;
        out.push({
          id: n.id,
          slug: n.slug,
          title: n.title,
          type: n.type,
          visibility: n.visibility,
          tags: n.tags,
          mtime: n.mtime,
        });
        if (out.length >= limit) break;
      }
      if (batch.length < batchSize) break;
      offset += batch.length;
    }

    return out;
  });

export const listPosts = createServerFn({ method: 'GET' }).handler(async (): Promise<PostSummary[]> => {
  const viewer = await requireViewer();
  const { db } = getServerContext();
  const rows = db
    .select({
      id: schema.notes.id,
      slug: schema.notes.slug,
      title: schema.notes.title,
      type: schema.notes.type,
      visibility: schema.notes.visibility,
      ownerId: schema.notes.ownerId,
      tags: schema.notes.tags,
      frontmatter: schema.notes.frontmatter,
      text: schema.notes.text,
      mtime: schema.notes.mtime,
    })
    .from(schema.notes)
    .where(eq(schema.notes.type, 'post'))
    .all();

  const posts: (PostSummary & { sortKey: number })[] = [];
  for (const row of rows) {
    if (!canView(viewer, row)) continue;
    const rawDate = typeof row.frontmatter?.date === 'string' ? row.frontmatter.date : null;
    const parsedDate = rawDate ? Date.parse(rawDate) : Number.NaN;
    const sortKey = Number.isFinite(parsedDate) ? parsedDate : row.mtime;
    posts.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      type: row.type,
      visibility: row.visibility,
      tags: row.tags,
      mtime: row.mtime,
      date: rawDate,
      excerpt: makeExcerpt(row.text, 220),
      sortKey,
    });
  }

  posts.sort((a, b) => b.sortKey - a.sortKey || b.mtime - a.mtime);
  return posts.map(({ sortKey: _sortKey, ...post }) => post);
});
