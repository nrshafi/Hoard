import { useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRightIcon, PencilLineIcon, SearchIcon } from 'lucide-react';
import { formatIsoDate, formatUtcDate, NoteTypeBadge, VisibilityBadge } from '~/components/notes/note-badges';
import { PageHeader } from '~/components/page';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { requireUser } from '~/lib/guards';
import { listPosts, listRecentNotes } from '~/server/notes';
import { RecentReading } from '~/components/library/recent-reading';
import { getRecentReading } from '~/server/library';

export const Route = createFileRoute('/')({
  beforeLoad: requireUser,
  head: () => ({ meta: [{ title: 'Notes · Hoard' }] }),
  loader: async () => {
    const [notes, posts, recent] = await Promise.all([
      listRecentNotes({ data: { limit: 15 } }),
      listPosts(),
      getRecentReading(),
    ]);
    return { notes, posts: posts.slice(0, 5), recent };
  },
  component: HomePage,
});

function HomePage() {
  const { notes, posts, recent } = Route.useLoaderData();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    void navigate({ to: '/search', search: { q } });
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid min-w-0 content-start gap-8">
        <section aria-label="Search archive">
          <form role="search" onSubmit={onSearchSubmit} className="relative flex gap-2">
            <label htmlFor="home-search" className="sr-only">
              Search notes and books
            </label>
            <div className="relative flex-1">
              <SearchIcon
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="home-search"
                type="search"
                name="q"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search notes, citations, and books…"
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        </section>

        <section aria-labelledby="recent-notes">
          <PageHeader
            title={<span id="recent-notes">Recent notes</span>}
            actions={
              <Button size="sm" render={<Link to="/new" />}>
                <PencilLineIcon aria-hidden="true" /> New note
              </Button>
            }
          />
          {notes.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              No notes are visible yet.{' '}
              <Link to="/new" className="font-medium text-primary underline-offset-4 hover:underline">
                Write your first note
              </Link>
              .
            </p>
          ) : (
            <ul className="grid gap-3">
              {notes.map((n) => (
                <li key={n.id}>
                  <Card className="transition-colors hover:bg-muted/40">
                    <CardHeader className="gap-1.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <CardTitle className="min-w-0 font-serif text-lg">
                          <Link
                            to="/n/$"
                            params={{ _splat: n.slug }}
                            className="break-words underline-offset-4 hover:underline"
                          >
                            {n.title}
                          </Link>
                        </CardTitle>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <NoteTypeBadge type={n.type} />
                          <VisibilityBadge visibility={n.visibility} compact />
                        </div>
                      </div>
                      <CardDescription>Updated {formatUtcDate(n.mtime)}</CardDescription>
                    </CardHeader>
                    {n.tags.length > 0 ? (
                      <CardContent className="flex flex-wrap gap-1.5 pt-0">
                        {n.tags.map((t) => (
                          <Badge key={t} variant="secondary" className="font-normal">
                            {t}
                          </Badge>
                        ))}
                      </CardContent>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="recent-posts">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="recent-posts" className="font-serif text-xl font-semibold">
              Recent posts
            </h2>
            <Link
              to="/blog"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              All posts <ArrowRightIcon className="size-3" aria-hidden="true" />
            </Link>
          </div>
          {posts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No posts published yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {posts.map((p) => (
                <li key={p.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <time dateTime={p.date ?? undefined}>
                      {p.date ? formatIsoDate(p.date) : formatUtcDate(p.mtime)}
                    </time>
                    <VisibilityBadge visibility={p.visibility} compact />
                  </div>
                  <h3 className="mt-1 font-serif text-base font-semibold">
                    <Link to="/n/$" params={{ _splat: p.slug }} className="underline-offset-4 hover:underline">
                      {p.title}
                    </Link>
                  </h3>
                  {p.excerpt ? (
                    <p className="mt-1 line-clamp-2 font-serif text-sm text-muted-foreground">{p.excerpt}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="grid content-start gap-6 lg:pt-1">
        <RecentReading items={recent} />
      </aside>
    </div>
  );
}
