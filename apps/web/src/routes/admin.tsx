import { createFileRoute } from '@tanstack/react-router';
import { IndexCard, InviteCard, UsersCard } from '~/components/admin/admin-panels';
import { PageHeader } from '~/components/page';
import { requireOwnerUser } from '~/lib/guards';
import { getAdminData } from '~/server/admin';

export const Route = createFileRoute('/admin')({
  beforeLoad: requireOwnerUser,
  head: () => ({ meta: [{ title: 'Admin · Hoard' }] }),
  loader: () => getAdminData(),
  component: AdminPage,
});

function AdminPage() {
  const { users, invites } = Route.useLoaderData();
  return (
    <>
      <PageHeader title="Admin" description="Owner only." />
      <div className="grid gap-6 lg:grid-cols-2">
        <InviteCard invites={invites} />
        <UsersCard users={users} />
        <IndexCard />
      </div>
    </>
  );
}
