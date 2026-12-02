import { createFileRoute, Link } from '@tanstack/react-router';
import { PencilLineIcon } from 'lucide-react';
import { NoteArticle } from '~/components/notes/note-article';
import { formatIsoDate, formatUtcDate, NoteTypeBadge, VisibilityBadge } from '~/components/notes/note-badges';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { requireUser } from '~/lib/guards';
import { cn } from '~/lib/utils';
import { getNote } from '~/server/notes';

export const Route = createFileRoute('/n/$')({
  beforeLoad: requireUser,
  loader: ({ params }) => getNote({ data: { slug: params._splat ?? '' } }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.title ?? 'Note'} · Hoard` }] }),
  notFoundComponent: NoteNotFound,
  component: NotePage,
});

function NoteNotFound() {
  const { _splat } = Route.useParams();
  const titleGuess = (_splat ?? '').split('/').pop()?.replace(/-/g, ' ') || 'Untitled';
  return (
    <div className="mx-auto max-w-xl py-8">
      <h1 className="font-serif text-2xl font-semibold">Note not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This note does not exist or is not visible to your account.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Back to notes
        </Button>
        <Button size="sm" render={<Link to="/new" search={{ title: titleGuess }} />}>
          <PencilLineIcon aria-hidden="true" />
          Create note
        </Button>
      </div>
    </div>
  );
}

function NotePage() {
  const note = Route.useLoaderData();
  const minDepth = note.headings.reduce((min, h) => (h.depth < min ? h.depth : min), 6);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <article className="min-w-0">
        <header className="mb-6 border-b pb-5">
          <p className="mb-1.5 truncate font-mono text-xs text-muted-foreground">{note.path}</p>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
              {note.title}
            </h1>
            {note.canEdit ? (
              <Button
                variant="outline"
                size="sm"
                render={<Link to="/edit/$" params={{ _splat: note.slug }} />}
              >
                <PencilLineIcon aria-hidden="true" /> Edit
              </Button>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <NoteTypeBadge type={note.type} />
            <VisibilityBadge visibility={note.visibility} />
            <span>By {note.ownerName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {note.date ? `Dated ${formatIsoDate(note.date)} · ` : null}
              Updated {formatUtcDate(note.updated)}
            </span>
          </div>

          {note.tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {note.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="font-normal">
                  #{tag}
                </Badge>
              ))}
            </div>
          ) : null}
        </header>

        <NoteArticle html={note.html} />
      </article>

      <aside aria-label="Note context" className="grid content-start gap-4">
        {note.headings.length > 0 ? (
          <Card size="sm">
            <CardHeader>
              <CardTitle className="font-serif">Contents</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <nav aria-label="Table of contents">
                <ul className="grid gap-1">
                  {note.headings.map((h) => {
                    const indent = Math.max(0, h.depth - minDepth);
                    return (
                      <li
                        key={h.id}
                        style={{ paddingLeft: `${indent * 0.75}rem` }}
                        className="min-w-0"
                      >
                        <a
                          href={`#${h.id}`}
                          className={cn(
                            'block truncate py-0.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
                            indent === 0 && 'font-medium text-foreground',
                          )}
                        >
                          {h.text}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </CardContent>
          </Card>
        ) : null}

        <Card size="sm">
          <CardHeader>
            <CardTitle className="font-serif">Backlinks</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {note.backlinks.length === 0 ? (
              <p className="text-muted-foreground">No other notes link here yet.</p>
            ) : (
              <ul className="grid gap-1.5">
                {note.backlinks.map((b) => (
                  <li key={b.id} className="flex items-baseline justify-between gap-2">
                    <Link
                      to="/n/$"
                      params={{ _splat: b.slug }}
                      className="min-w-0 truncate text-primary underline-offset-4 hover:underline"
                    >
                      {b.title}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground capitalize">{b.type}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="font-serif">Cited works</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {note.citedWorks.length === 0 ? (
              <p className="text-muted-foreground">No works cited in this note.</p>
            ) : (
              <ul className="grid gap-2">
                {note.citedWorks.map((w) => (
                  <li key={w.citekey}>
                    {w.exists ? (
                      <Link
                        to="/works/$citekey"
                        params={{ citekey: w.citekey }}
                        className="block text-primary underline-offset-4 hover:underline"
                      >
                        <span className="font-serif font-medium">{w.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[w.authors.join(', '), w.year, `@${w.citekey}`].filter(Boolean).join(' · ')}
                        </span>
                      </Link>
                    ) : (
                      <span className="block text-muted-foreground">
                        @{w.citekey} <span className="text-xs">(not in library)</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
