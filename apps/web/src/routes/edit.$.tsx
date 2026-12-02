import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { NoteEditor } from '~/components/editor/note-editor';
import { PageHeader } from '~/components/page';
import { Button } from '~/components/ui/button';
import { requireUser } from '~/lib/guards';
import { getNoteSource } from '~/server/notes';

export const Route = createFileRoute('/edit/$')({
  beforeLoad: requireUser,
  loader: ({ params }) => getNoteSource({ data: { slug: params._splat ?? '' } }),
  head: ({ loaderData }) => ({ meta: [{ title: `Edit ${loaderData?.title ?? 'note'} · Hoard` }] }),
  notFoundComponent: () => (
    <div className="mx-auto max-w-xl py-8">
      <h1 className="font-serif text-2xl font-semibold">Note not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">This note does not exist or is not visible to you.</p>
      <Button variant="outline" size="sm" className="mt-4" render={<Link to="/" />}>
        Back to notes
      </Button>
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-xl py-8">
      <h1 className="font-serif text-2xl font-semibold">Cannot edit note</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {error instanceof Error ? error.message : 'You do not have permission to edit this note.'}
      </p>
      <Button variant="outline" size="sm" className="mt-4" render={<Link to="/" />}>
        Back to notes
      </Button>
    </div>
  ),
  component: EditPage,
});

function EditPage() {
  const data = Route.useLoaderData();
  const router = useRouter();

  async function reloadFromDisk() {
    const fresh = await getNoteSource({ data: { slug: data.slug } });
    return { content: fresh.content, hash: fresh.hash };
  }

  return (
    <>
      <PageHeader title={`Edit: ${data.title}`} description={data.path} />
      <NoteEditor
        mode="edit"
        initialPath={data.path}
        initialContent={data.content}
        initialHash={data.hash}
        slug={data.slug}
        canChangePath={false}
        onReloadFromDisk={reloadFromDisk}
        onSaved={() => {
          void router.invalidate();
        }}
      />
    </>
  );
}
