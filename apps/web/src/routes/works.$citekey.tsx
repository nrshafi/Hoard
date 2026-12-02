import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { BookOpenIcon } from 'lucide-react';
import { NoteList, RenderedNote } from '~/components/library/note-list';
import { PageHeader } from '~/components/page';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { requireUser } from '~/lib/guards';
import { getWorkPage } from '~/server/library';

export const Route = createFileRoute('/works/$citekey')({
  beforeLoad: requireUser,
  loader: ({ params }) => getWorkPage({ data: { citekey: params.citekey } }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.work.title ?? 'Work'} · Hoard` }] }),
  notFoundComponent: () => <p className="text-muted-foreground">This work was not found.</p>,
  component: WorkPage,
});

const ROLE_LABEL: Record<string, string> = { author: 'Author', translator: 'Translator', editor: 'Editor' };

function WorkPage() {
  const page = Route.useLoaderData();
  const { work, people, editions, anchors, citingNotes, note } = page;
  if (!work) throw notFound();

  return (
    <article className="mx-auto w-full max-w-4xl">
      <PageHeader
        title={work.title}
        description={work.subtitle ?? undefined}
        actions={<Badge variant="secondary">@{work.citekey}</Badge>}
      />

      <dl className="mb-8 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        {people.map((p) => (
          <div key={`${p.id}-${p.role}`} className="contents">
            <dt className="text-muted-foreground">{ROLE_LABEL[p.role] ?? p.role}</dt>
            <dd>
              <Link to="/people/$id" params={{ id: p.id }} className="underline-offset-4 hover:underline">
                {p.name}
              </Link>
            </dd>
          </div>
        ))}
        {work.year ? (
          <>
            <dt className="text-muted-foreground">Year</dt>
            <dd>{work.year}</dd>
          </>
        ) : null}
        {work.language ? (
          <>
            <dt className="text-muted-foreground">Language</dt>
            <dd>{work.language}</dd>
          </>
        ) : null}
      </dl>

      <section aria-labelledby="editions-h" className="mb-10">
        <h2 id="editions-h" className="mb-3 font-serif text-xl font-semibold">
          Editions
        </h2>
        {editions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No editions available to you.</p>
        ) : (
          <ul className="grid gap-2">
            {editions.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
                <div className="min-w-0">
                  <div className="font-medium">{e.label ?? 'Untitled edition'}</div>
                  <div className="text-xs text-muted-foreground">
                    {[e.publisher, e.language, e.pageCount ? `${e.pageCount} pages` : null, e.isbn ? `ISBN ${e.isbn}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <Button
                  size="sm"
                  render={
                    <Link
                      to="/read/$editionId"
                      params={{ editionId: e.id }}
                      search={e.lastPageIndex ? { p: e.lastPageIndex } : {}}
                    />
                  }
                >
                  <BookOpenIcon aria-hidden="true" />
                  {e.lastPageIndex ? 'Continue' : 'Read'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="anchors-h" className="mb-10">
        <h2 id="anchors-h" className="mb-3 font-serif text-xl font-semibold">
          Highlights
        </h2>
        {anchors.length === 0 ? (
          <p className="text-sm text-muted-foreground">No passages have been cited yet.</p>
        ) : (
          <ul className="grid gap-4">
            {anchors.map((a) => (
              <li key={a.id} className="rounded-lg border bg-card p-4">
                <blockquote className="border-l-2 pl-3 font-serif leading-relaxed">{a.exact}</blockquote>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>p. {a.pageLabel ?? a.pageIndex + 1}</span>
                  {a.paragraph ? <span>¶ {a.paragraph}</span> : null}
                  {editions.length > 1 && a.editionLabel ? <span>{a.editionLabel}</span> : null}
                  {a.status === 'orphaned' ? <Badge variant="outline">orphaned</Badge> : null}
                  <Link
                    to="/read/$editionId"
                    params={{ editionId: a.editionId }}
                    search={{ a: a.id }}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Open in reader
                  </Link>
                </div>
                {a.citedBy.length ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Cited in{' '}
                    {a.citedBy.map((n, i) => (
                      <span key={n.id}>
                        {i > 0 ? ', ' : ''}
                        <Link to="/n/$" params={{ _splat: n.slug }} className="underline-offset-4 hover:underline">
                          {n.title}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="notes-h" className="mb-10">
        <h2 id="notes-h" className="mb-3 font-serif text-xl font-semibold">
          Notes citing this work
        </h2>
        <NoteList notes={citingNotes} empty="No notes cite this work yet." />
      </section>

      {note ? (
        <section aria-labelledby="note-h">
          <h2 id="note-h" className="mb-3 font-serif text-xl font-semibold">
            <Link to="/n/$" params={{ _splat: note.slug }} className="underline-offset-4 hover:underline">
              {note.title}
            </Link>
          </h2>
          <RenderedNote html={note.html} />
        </section>
      ) : null}
    </article>
  );
}
