import { canView, formatCitationLabel, type CiteGroup, type Ownable, type Viewer, type WikiLink } from '@hoard/core';
import {
  asc,
  eq,
  getAnchor,
  getWorkByCitekey,
  listEditionsForWork,
  schema,
  type AnchorRow,
  type EditionRow,
  type HoardDb,
  type WorkRow,
} from '@hoard/db';
import type { RenderContext, ResolvedCitation, ResolvedLink } from '@hoard/markdown';
import { audienceViewerFor, loadViewerById } from './viewers.ts';
import { normalizeEmbedTarget, type VaultFileResolver } from './vaultFiles.ts';

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif)$/i;
const FILE_EXT_RE = /\.[a-z0-9]+$/i;
const MAX_QUOTE_CHARS = 300;

interface NoteLookupEntry {
  id: string;
  slug: string;
  title: string;
  ownerId: string;
  visibility: Ownable['visibility'];
}

interface WorkBundle {
  work: WorkRow;
  authors: string[];
  editions: EditionRow[];
}

function encodePathSegments(relPath: string): string {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function truncateQuote(text: string, maxChars = MAX_QUOTE_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

/**
 * Resolve a page locator value (printed label like "iv" or 1-based number like "12" or "12-15")
 * to a 0-based pageIndex using `pageLabels` when available.
 */
export function resolveLocatorPageIndex(
  value: string,
  pageLabels: (string | null)[] | null | undefined,
  pageCount: number | null | undefined,
): number | null {
  const first = value.split(/[-–—]/)[0]?.trim() ?? '';
  if (!first) return null;

  if (pageLabels && pageLabels.length > 0) {
    const exact = pageLabels.findIndex((l) => typeof l === 'string' && l.trim() === first);
    if (exact !== -1 && (pageCount == null || exact < pageCount)) return exact;

    const lower = first.toLowerCase();
    const ci = pageLabels.findIndex((l) => typeof l === 'string' && l.trim().toLowerCase() === lower);
    if (ci !== -1 && (pageCount == null || ci < pageCount)) return ci;
  }

  if (/^\d+$/.test(first)) {
    const num = Number.parseInt(first, 10);
    if (num >= 1 && (pageCount == null || num <= pageCount)) return num - 1;
  }

  return null;
}

function buildNoteLookup(db: HoardDb): Map<string, NoteLookupEntry> {
  const all = db
    .select({
      id: schema.notes.id,
      slug: schema.notes.slug,
      title: schema.notes.title,
      aliases: schema.notes.aliases,
      ownerId: schema.notes.ownerId,
      visibility: schema.notes.visibility,
    })
    .from(schema.notes)
    .all();

  const map = new Map<string, NoteLookupEntry>();
  const put = (key: string, entry: NoteLookupEntry) => {
    const k = key.trim().toLowerCase();
    if (k && !map.has(k)) map.set(k, entry);
  };

  // Precedence matches @hoard/db resolveNoteLinkTargets: slug -> basename -> title -> aliases.
  for (const n of all) put(n.slug, n);
  for (const n of all) put(n.slug.split('/').pop() ?? '', n);
  for (const n of all) put(n.title, n);
  for (const n of all) {
    for (const alias of n.aliases) put(alias, n);
  }
  return map;
}

function loadWorkBundle(db: HoardDb, citekey: string): WorkBundle | null {
  const work = getWorkByCitekey(db, citekey);
  if (!work) return null;

  const peopleRows = db
    .select({ name: schema.people.name, role: schema.workPeople.role })
    .from(schema.workPeople)
    .innerJoin(schema.people, eq(schema.people.id, schema.workPeople.personId))
    .where(eq(schema.workPeople.workId, work.id))
    .orderBy(asc(schema.workPeople.position), asc(schema.people.name))
    .all();

  const authors = peopleRows.filter((p) => p.role === 'author').map((p) => p.name);
  const fallbackPeople = authors.length > 0 ? authors : peopleRows.map((p) => p.name);
  const editions = listEditionsForWork(db, work.id);

  return {
    work,
    authors: fallbackPeople,
    editions,
  };
}

/**
 * Whose eyes a rendered note is for. The HTML is stored once per note and shown to everyone who can open the note,
 * so it must not contain anything the note's audience (or its author) could not see themselves:
 *  - `author`: the note's owner. Citations resolve only for editions the author can view (the archive owner can
 *    view everything, so their notes keep quotes and titles for family: "family sees the quote, not a download").
 *  - `audience`: the note's ownerId + visibility. Wikilinks resolve only to notes visible to the whole audience.
 */
export interface RenderScope {
  author: Viewer;
  audience: Ownable;
}

export interface RenderEnv {
  /** Context for a note owned by `ownerId` with `visibility` (author viewer is loaded from the users table). */
  forNote(note: { ownerId: string; visibility: Ownable['visibility'] }): RenderContext;
  forScope(scope: RenderScope): RenderContext;
}

export interface RenderEnvOptions {
  /** Resolves `![[file]]` targets to vault paths; without it embeds use the cleaned target as written. */
  vaultFiles?: VaultFileResolver;
}

/**
 * Shared, cached lookups for one render pass (note index, works, anchors, author viewers) from which a
 * viewer-scoped RenderContext is derived per note.
 */
export function createRenderEnv(db: HoardDb, envOpts: RenderEnvOptions = {}): RenderEnv {
  const noteLookup = buildNoteLookup(db);
  const workCache = new Map<string, WorkBundle | null>();
  const anchorCache = new Map<string, AnchorRow | null>();
  const viewerCache = new Map<string, Viewer>();

  const getWorkBundleCached = (citekey: string): WorkBundle | null => {
    if (!workCache.has(citekey)) {
      workCache.set(citekey, loadWorkBundle(db, citekey));
    }
    return workCache.get(citekey) ?? null;
  };

  const getAnchorCached = (id: string): AnchorRow | null => {
    if (!anchorCache.has(id)) {
      anchorCache.set(id, getAnchor(db, id) ?? null);
    }
    return anchorCache.get(id) ?? null;
  };

  const forScope = ({ author, audience }: RenderScope): RenderContext => {
    const audienceViewer = audienceViewerFor(audience, author);
    const noteVisible = (n: NoteLookupEntry): boolean => canView(author, n) && canView(audienceViewer, n);

    const missingCitation = (citekey: string): ResolvedCitation => ({
      href: `/works/${encodeURIComponent(citekey)}`,
      label: citekey,
      missing: true,
    });

    return {
      resolveWikilink(link: WikiLink): ResolvedLink {
        const target = link.target.trim();
        if (!target && link.heading) {
          return { href: '', exists: true };
        }
        const key = target.toLowerCase().replace(/\.md$/i, '');
        const found = noteLookup.get(key);
        if (found && noteVisible(found)) {
          return {
            href: `/n/${encodePathSegments(found.slug)}`,
            exists: true,
            title: found.title,
          };
        }
        // Missing and not-visible targets look identical: the raw text, no title, no existence signal.
        return {
          href: `/n/${encodePathSegments(target.replace(/\.md$/i, ''))}`,
          exists: false,
        };
      },

      resolveEmbed(link: WikiLink): { href: string; kind: 'image' | 'file' } | null {
        // Vault files are served to non-owners only when an owner-authored, viewable note embeds them (see
        // server/files.ts), so a note by anyone else cannot embed a file and gets a plain missing link instead.
        if (author.role !== 'owner') return null;
        const path = envOpts.vaultFiles ? envOpts.vaultFiles.resolve(link.target) : normalizeEmbedTarget(link.target);
        if (!path) return null;
        return {
          href: `/f/vault/${encodePathSegments(path)}`,
          kind: IMAGE_EXT_RE.test(path) ? 'image' : 'file',
        };
      },

      resolveCitation(_group: CiteGroup, item: CiteGroup['items'][number]): ResolvedCitation {
        const bundle = getWorkBundleCached(item.citekey);
        if (!bundle) return missingCitation(item.citekey);

        const { work, authors } = bundle;
        // Editions of this work the note's author may open; everything shown below hangs off these.
        const editions = bundle.editions.filter((e) => canView(author, e));
        if (author.role !== 'owner' && editions.length === 0) return missingCitation(item.citekey);
        const defaultEdition = editions[0];

        if (item.anchorId) {
          const anchor = getAnchorCached(item.anchorId);
          if (anchor) {
            const edition = editions.find((e) => e.id === anchor.editionId);
            // The anchor must sit in a viewable edition of the cited work, not just any edition.
            if (!edition) return missingCitation(item.citekey);
            const pageLabel = anchor.pageLabel ?? edition.pageLabels?.[anchor.pageIndex] ?? String(anchor.pageIndex + 1);
            const label =
              formatCitationLabel({
                authors,
                year: work.year,
                pageLabel,
                paragraph: anchor.paragraph,
                locator: item.locator,
              }) || item.citekey;
            return {
              href: `/read/${anchor.editionId}?a=${encodeURIComponent(anchor.id)}`,
              label,
              quote: truncateQuote(anchor.exact),
              title: work.title,
            };
          }
        }

        if (item.locator && defaultEdition) {
          let href = `/works/${encodeURIComponent(item.citekey)}`;
          if (item.locator.label === 'p' || item.locator.label === 'pp') {
            const pageIndex = resolveLocatorPageIndex(
              item.locator.value,
              defaultEdition.pageLabels,
              defaultEdition.pageCount,
            );
            if (pageIndex !== null) {
              href = `/read/${defaultEdition.id}?p=${pageIndex}`;
            }
          }
          const label =
            formatCitationLabel({
              authors,
              year: work.year,
              locator: item.locator,
            }) || item.citekey;
          return {
            href,
            label,
            title: work.title,
          };
        }

        const label =
          formatCitationLabel({
            authors,
            year: work.year,
            locator: item.locator,
          }) || item.citekey;
        return {
          href: `/works/${encodeURIComponent(item.citekey)}`,
          label,
          title: work.title,
        };
      },
    };
  };

  return {
    forScope,
    forNote(note) {
      let author = viewerCache.get(note.ownerId);
      if (!author) {
        author = loadViewerById(db, note.ownerId);
        viewerCache.set(note.ownerId, author);
      }
      return forScope({ author, audience: { ownerId: note.ownerId, visibility: note.visibility } });
    },
  };
}

/** Single-scope RenderContext (see RenderScope). For many notes use createRenderEnv and forNote. */
export function createRenderContext(db: HoardDb, opts: RenderScope & RenderEnvOptions): RenderContext {
  return createRenderEnv(db, { vaultFiles: opts.vaultFiles }).forScope(opts);
}
