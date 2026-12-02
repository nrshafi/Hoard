import { createFileRoute } from '@tanstack/react-router';
import { LibraryList } from '~/components/library/library-list';
import { PageHeader } from '~/components/page';
import { requireUser } from '~/lib/guards';
import { getLibrary } from '~/server/library';

export const Route = createFileRoute('/library')({
  beforeLoad: requireUser,
  head: () => ({ meta: [{ title: 'Library · Hoard' }] }),
  loader: () => getLibrary(),
  component: LibraryPage,
});

function LibraryPage() {
  const { works } = Route.useLoaderData();
  return (
    <>
      <PageHeader title="Library" description={`${works.length} ${works.length === 1 ? 'work' : 'works'}`} />
      <LibraryList works={works} />
    </>
  );
}
