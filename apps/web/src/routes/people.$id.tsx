import { createFileRoute, Link } from '@tanstack/react-router';
import { NoteList, RenderedNote } from '~/components/library/note-list';
import { PageHeader } from '~/components/page';
import { requireUser } from '~/lib/guards';
import { getPersonPage } from '~/server/library';

export const Route = createFileRoute('/people/$id')({
  beforeLoad: requireUser,
  loader: ({ params }) => getPersonPage({ data: { id: params.id } }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.person.name ?? 'Person'} · Hoard` }] }),
  notFoundComponent: () => <p className="text-muted-foreground">This person was not found.</p>,
  component: PersonPage,
});

const ROLE_HEADING: Record<string, string> = { author: 'Works', translator: 'Translations', editor: 'Edited' };

function PersonPage() {
  const { person, works, citingNotes, note } = Route.useLoaderData();
  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title={person.name}
        description={person.nameVariants.length ? `Also written: ${person.nameVariants.join(', ')}` : undefined}
      />

      {works.length === 0 ? (
        <p className="mb-8 text-sm text-muted-foreground">No works visible to you.</p>
      ) : (
        works.map((g) => (
          <section key={g.role} className="mb-8" aria-labelledby={`role-${g.role}`}>
            <h2 id={`role-${g.role}`} className="mb-3 font-serif text-xl font-semibold">
              {ROLE_HEADING[g.role] ?? g.role}
            </h2>
            <ul className="grid gap-2">
              {g.works.map((w) => (
                <li key={w.id} className="rounded-lg border bg-card p-3">
                  <Link
                    to="/works/$citekey"
                    params={{ citekey: w.citekey }}
                    className="font-serif font-semibold underline-offset-4 hover:underline"
                  >
                    {w.title}
                  </Link>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {[w.year, `${w.editionCount} ${w.editionCount === 1 ? 'edition' : 'editions'}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <section className="mb-8" aria-labelledby="citing-h">
        <h2 id="citing-h" className="mb-3 font-serif text-xl font-semibold">
          Notes citing their works
        </h2>
        <NoteList notes={citingNotes} empty="No notes cite their works yet." />
      </section>

      {note ? (
        <section aria-labelledby="pnote-h">
          <h2 id="pnote-h" className="mb-3 font-serif text-xl font-semibold">
            <Link to="/n/$" params={{ _splat: note.slug }} className="underline-offset-4 hover:underline">
              {note.title}
            </Link>
          </h2>
          <RenderedNote html={note.html} />
        </section>
      ) : null}
    </div>
  );
}
