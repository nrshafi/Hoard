import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { SearchIcon } from 'lucide-react';
import { Input } from '~/components/ui/input';
import type { LibraryWork } from '~/server/library';

function matches(w: LibraryWork, q: string): boolean {
  if (!q) return true;
  const hay = [w.title, w.subtitle ?? '', w.citekey, String(w.year ?? ''), ...w.authors.map((a) => a.name)]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => hay.includes(term));
}

/** Works grid with a client-side filter box. */
export function LibraryList({ works }: { works: LibraryWork[] }) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const shown = useMemo(() => works.filter((w) => matches(w, deferred.trim())), [works, deferred]);

  return (
    <div>
      <div className="relative mb-5 max-w-sm">
        <label htmlFor="library-filter" className="sr-only">
          Filter works by title, author or year
        </label>
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id="library-filter"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter works…"
          autoComplete="off"
          className="pl-8"
        />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {shown.length} {shown.length === 1 ? 'work' : 'works'} shown
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {works.length === 0 ? 'No works in the library yet.' : 'No works match that filter.'}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((w) => (
            <li key={w.id}>
              <Link
                to="/works/$citekey"
                params={{ citekey: w.citekey }}
                className="block h-full rounded-lg border bg-card p-4 transition-colors hover:bg-muted/40"
              >
                <span className="block font-serif text-lg leading-snug font-semibold">{w.title}</span>
                {w.subtitle ? <span className="block text-sm text-muted-foreground">{w.subtitle}</span> : null}
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {w.authors.length ? w.authors.map((a) => a.name).join(', ') : 'Unknown author'}
                </span>
                <span className="mt-3 block text-xs text-muted-foreground">
                  {[
                    w.year,
                    `${w.editionCount} ${w.editionCount === 1 ? 'edition' : 'editions'}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
