import { createFileRoute, Link } from '@tanstack/react-router';
import { PencilLineIcon } from 'lucide-react';
import { formatIsoDate, formatUtcDate, VisibilityBadge } from '~/components/notes/note-badges';
import { Column, PageHeader } from '~/components/page';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { requireUser } from '~/lib/guards';
import { listPosts } from '~/server/notes';

export const Route = createFileRoute('/blog')({
  beforeLoad: requireUser,
  head: () => ({ meta: [{ title: 'Blog · Hoard' }] }),
  loader: () => listPosts(),
  component: BlogPage,
});

function BlogPage() {
  const posts = Route.useLoaderData();

  return (
    <Column>
      <PageHeader
        title="Blog"
        description="Essays and posts, newest first."
        actions={
          <Button size="sm" variant="outline" render={<Link to="/new" />}>
            <PencilLineIcon aria-hidden="true" /> New post
          </Button>
        }
      />

      {posts.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          No posts are visible to your account yet.
        </p>
      ) : (
        <ul className="divide-y">
          {posts.map((p) => (
            <li key={p.id} className="py-5 first:pt-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <time dateTime={p.date ?? undefined}>
                  {p.date ? formatIsoDate(p.date) : formatUtcDate(p.mtime)}
                </time>
                <VisibilityBadge visibility={p.visibility} compact />
              </div>
              <h2 className="mt-1 font-serif text-xl font-semibold">
                <Link to="/n/$" params={{ _splat: p.slug }} className="underline-offset-4 hover:underline">
                  {p.title}
                </Link>
              </h2>
              {p.excerpt ? <p className="mt-1.5 font-serif text-muted-foreground">{p.excerpt}</p> : null}
              {p.tags.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {p.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="font-normal">
                      #{t}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Column>
  );
}
