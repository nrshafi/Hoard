import { useState, type FormEvent } from 'react';
import { useRouter } from '@tanstack/react-router';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { createInviteFn, reindexVault, revokeInviteFn, type AdminData } from '~/server/admin';

const GROUPS = ['family', 'friends'] as const;

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          toast.error('Could not copy. Select the link and copy it manually.');
        }
      }}
    >
      {done ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
      {done ? 'Copied' : label}
    </Button>
  );
}

export function UsersCard({ users }: { users: AdminData['users'] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Users</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="truncate font-medium">{u.name}</div>
                <div className="truncate text-xs text-muted-foreground">{u.email}</div>
              </div>
              <div className="flex gap-1">
                <Badge variant={u.role === 'owner' ? 'default' : 'secondary'}>{u.role}</Badge>
                {u.groups.map((g) => (
                  <Badge key={g} variant="outline">
                    {g}
                  </Badge>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function InviteCard({ invites }: { invites: AdminData['invites'] }) {
  const router = useRouter();
  const [created, setCreated] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const res = await createInviteFn({
        data: {
          role: form.get('role') === 'owner' ? 'owner' : 'member',
          groups: GROUPS.filter((g) => form.get(`group-${g}`) === 'on'),
          email: String(form.get('email') ?? '').trim(),
          ttlHours: Number(form.get('ttlHours')) || 168,
        },
      });
      setCreated(`${window.location.origin}${res.path}`);
      await router.invalidate();
    } catch {
      setError('Could not create the invite. Check the email address and lifetime.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Invite someone</CardTitle>
        <CardDescription>They get a one-time link to set a name and password.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="invite-email">Email (optional, locks the invite to this address)</Label>
            <Input id="invite-email" type="email" name="email" autoComplete="off" />
          </div>
          <div className="flex flex-wrap gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <select
                id="invite-role"
                name="role"
                defaultValue="member"
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="member">Member</option>
                <option value="owner">Owner</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="invite-ttl">Valid for (hours)</Label>
              <Input id="invite-ttl" name="ttlHours" type="number" min={1} max={2160} defaultValue={168} className="w-28" />
            </div>
            <fieldset className="grid gap-1.5">
              <legend className="text-sm font-medium">Groups</legend>
              <div className="flex gap-3 pt-1.5 text-sm">
                {GROUPS.map((g) => (
                  <label key={g} className="flex items-center gap-1.5">
                    <input type="checkbox" name={`group-${g}`} className="size-4 accent-primary" /> {g}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? 'Creating…' : 'Create invite'}
            </Button>
          </div>
        </form>

        {created ? (
          <div className="rounded-md border bg-muted/40 p-3" role="status">
            <p className="mb-2 text-sm font-medium">Invite link (shown once, copy it now)</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 text-xs break-all">{created}</code>
              <CopyButton text={created} />
            </div>
          </div>
        ) : null}

        <div>
          <h3 className="mb-2 text-sm font-medium">Open invites</h3>
          {invites.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="divide-y text-sm">
              {invites.map((i) => (
                <li key={i.token} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="truncate">
                      {i.email ?? 'Any email'} · {i.role}
                      {i.groups.length ? ` · ${i.groups.join(', ')}` : ''}
                    </div>
                    <div className="text-xs text-muted-foreground">Expires {fmtDate(i.expiresAt)}</div>
                  </div>
                  <div className="flex gap-2">
                    <CopyButton text={`${typeof window === 'undefined' ? '' : window.location.origin}/invite/${i.token}`} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await revokeInviteFn({ data: { token: i.token } });
                        await router.invalidate();
                      }}
                    >
                      Revoke
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function IndexCard() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function run(force: boolean) {
    setPending(true);
    setResult(null);
    try {
      const r = await reindexVault({ data: { force } });
      setResult(
        `${r.totalFiles} files: ${r.indexed} indexed, ${r.skipped} unchanged, ${r.deleted} removed, ${r.reRendered} re-rendered.`,
      );
    } catch {
      setResult('Reindex failed. Check the server log.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Index</CardTitle>
        <CardDescription>Rebuild the search index from the vault folder.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending} onClick={() => run(false)}>
            {pending ? 'Indexing…' : 'Reindex vault'}
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => run(true)}>
            Force full reindex
          </Button>
        </div>
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {result}
        </p>
      </CardContent>
    </Card>
  );
}
