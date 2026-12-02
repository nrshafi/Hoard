import { useEffect, useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { SearchIcon } from 'lucide-react';
import { NoteTypeBadge, VisibilityBadge } from '~/components/notes/note-badges';
import { PageHeader } from '~/components/page';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { requireUser } from '~/lib/guards';
import { searchAll } from '~/server/search';

interface SearchParams {
  q: string;
}

export const Route = createFileRoute('/search')({
  beforeLoad: requireUser,
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    q: typeof search.q === 'string' ? search.q.trim().slice(0, 200) : '',
  }),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => {
    if (!deps.q) return { notes: [], editions: [], totalNotes: 0, totalPages: 0 };
    return searchAll({ data: { q: deps.q } });
  },
  head: ({ match }) => {
    const q = (match.search as SearchParams | undefined)?.q;
    return { meta: [{ title: q ? `Search: ${q} · Hoard` : 'Search · Hoard' }] };
  },
  component: SearchPage,
});

function SearchPage() {
  const { q } = Route.useSearch();
  const data = Route.useLoaderData();
  const navigate = useNavigate();
  const [input, setInput] = useState(q);

  useEffect(() => {
    setInput(q);
  }, [q]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    void navigate({ to: '/search', search: { q: trimmed } });
  }

  const totalResults = data.totalNotes + data.totalPages;

  return (
    <>
      <PageHeader
        title={q ? <>Results for &ldquo;{q}&rdquo;</> : 'Search'}
        description={
          q
            ? `${data.totalNotes} ${data.totalNotes === 1 ? 'note' : 'notes'}, ${data.totalPages} ${data.totalPages === 1 ? 'book page' : 'book pages'}`
            : 'Search notes and the text of books you can read.'
        }
      />

      <form role="search" onSubmit={onSubmit} className="mb-6 flex max-w-xl gap-2">
        <label htmlFor="search-page-input" className="sr-only">
          Search query
        </label>
        <div className="relative flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="search-page-input"
            type="search"
            name="q"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search notes and books…"
            className="pl-9"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      {!q ? (
        <p className="text-sm text-muted-foreground">Type a word or phrase to search your archive.</p>
      ) : totalResults === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          No notes or book pages matched &ldquo;{q}&rdquo;. Try a shorter keyword or prefix with{' '}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">*</code>.
        </div>
      ) : (
        <div className="grid gap-8">
          <section aria-labelledby="notes-results">
            <h2 id="notes-results" className="mb-3 font-serif text-lg font-semibold">
              Notes ({data.notes.length})
            </h2>
            {data.notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching notes.</p>
            ) : (
              <ul className="grid gap-3">
                {data.notes.map((n) => (
                  <li key={n.id} className="rounded-lg border bg-card p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to="/n/$"
                        params={{ _splat: n.slug }}
                        className="font-serif text-base font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {n.title}
                      </Link>
                      <div className="flex items-center gap-1.5">
                        <NoteTypeBadge type={n.type} />
                        <VisibilityBadge visibility={n.visibility} compact />
                      </div>
                    </div>
                    {n.snippetHtml ? (
                      <p
                        className="mt-1.5 text-sm text-muted-foreground [&_mark]:rounded [&_mark]:bg-accent [&_mark]:px-0.5 [&_mark]:font-medium [&_mark]:text-foreground"
                        dangerouslySetInnerHTML={{ __html: n.snippetHtml }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="book-results">
            <h2 id="book-results" className="mb-3 font-serif text-lg font-semibold">
              Book pages ({data.totalPages})
            </h2>
            {data.editions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching book pages.</p>
            ) : (
              <ul className="grid gap-4">
                {data.editions.map((ed) => (
                  <li key={ed.editionId} className="rounded-lg border bg-card p-4">
                    <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <Link
                        to="/works/$citekey"
                        params={{ citekey: ed.citekey }}
                        className="font-serif text-base font-semibold text-primary underline-offset-4 hover:underline"
                      >
                        {ed.workTitle}
                      </Link>
                      {ed.editionLabel ? (
                        <span className="text-xs text-muted-foreground">{ed.editionLabel}</span>
                      ) : null}
                    </div>
                    <ul className="grid gap-2.5 border-t pt-2.5">
                      {ed.hits.map((h) => (
                        <li key={`${ed.editionId}-${h.pageIndex}`} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
                          <Link
                            to="/read/$editionId"
                            params={{ editionId: ed.editionId }}
                            search={{ p: h.pageIndex }}
                            className="shrink-0"
                          >
                            <Badge variant="secondary" className="hover:bg-accent">
                              p. {h.pageLabel ?? h.pageIndex + 1}
                            </Badge>
                          </Link>
                          <p
                            className="min-w-0 text-sm text-muted-foreground [&_mark]:rounded [&_mark]:bg-accent [&_mark]:px-0.5 [&_mark]:font-medium [&_mark]:text-foreground"
                            dangerouslySetInnerHTML={{ __html: h.snippetHtml }}
                          />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
