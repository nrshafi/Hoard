import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowLeftIcon } from 'lucide-react';
import { ReaderMount } from '~/components/reader/reader-mount';
import { Button } from '~/components/ui/button';
import { requireUser } from '~/lib/guards';
import { getReaderData } from '~/server/reader';

interface ReadSearch {
  /** Anchor id to focus and flash. */
  a?: string;
  /** Zero-based page index to open. */
  p?: number;
}

export const Route = createFileRoute('/read/$editionId')({
  validateSearch: (search: Record<string, unknown>): ReadSearch => {
    const out: ReadSearch = {};
    if (typeof search.a === 'string' && search.a.length > 0 && search.a.length <= 100) out.a = search.a;
    const p = typeof search.p === 'string' ? Number(search.p) : search.p;
    if (typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < 100_000) out.p = p;
    return out;
  },
  beforeLoad: requireUser,
  loaderDeps: ({ search }) => ({ a: search.a }),
  loader: ({ params, deps }) => getReaderData({ data: { editionId: params.editionId, anchorId: deps.a } }),
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.work.title ?? 'Reader'} · Hoard` }] }),
  notFoundComponent: () => <p className="p-6 text-muted-foreground">This edition was not found.</p>,
  component: ReaderPage,
});

function ReaderPage() {
  const data = Route.useLoaderData();
  const { p } = Route.useSearch();
  // Explicit ?p wins, then the anchor's page, then where the viewer left off.
  const initialPage = p ?? data.focusAnchor?.pageIndex ?? data.position?.pageIndex ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b bg-card px-3 py-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Back to ${data.work.title}`}
          render={<Link to="/works/$citekey" params={{ citekey: data.work.citekey }} />}
        >
          <ArrowLeftIcon aria-hidden="true" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-sm leading-tight font-semibold">{data.work.title}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {[data.authors.map((a) => a.name).join(', '), data.edition.label].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      <ReaderMount key={data.edition.id} data={data} initialPage={initialPage} />
    </div>
  );
}
