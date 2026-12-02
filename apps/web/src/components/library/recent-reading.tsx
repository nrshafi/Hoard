import { Link } from '@tanstack/react-router';
import type { RecentReadingItem } from '~/server/library';

/**
 * "Continue reading" strip. Drop into a page and feed it `getRecentReading()` from ~/server/library:
 *
 *   loader: async () => ({ recent: await getRecentReading() })
 *   ...
 *   <RecentReading items={recent} />
 *
 * Renders nothing when there is no reading history.
 */
export function RecentReading({ items }: { items: RecentReadingItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="recent-reading-heading">
      <h2 id="recent-reading-heading" className="mb-2 font-serif text-lg font-semibold">
        Continue reading
      </h2>
      <ul className="flex gap-3 overflow-x-auto pb-1">
        {items.map((it) => (
          <li key={it.editionId} className="shrink-0">
            <Link
              to="/read/$editionId"
              params={{ editionId: it.editionId }}
              search={{ p: it.pageIndex }}
              className="block w-56 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40"
            >
              <span className="line-clamp-2 font-serif font-semibold leading-snug">{it.workTitle}</span>
              {it.editionLabel ? (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{it.editionLabel}</span>
              ) : null}
              <span className="mt-2 block text-xs text-muted-foreground">
                Page {it.pageLabel ?? it.pageIndex + 1}
                {it.pageCount ? ` of ${it.pageCount}` : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
