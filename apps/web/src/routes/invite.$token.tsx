import { useState, type FormEvent } from 'react';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { AuthCard, FormError } from '~/components/auth/auth-card';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { authClient } from '~/lib/auth-client';
import { acceptInviteFn, getInvitePreview } from '~/server/session';

export const Route = createFileRoute('/invite/$token')({
  head: () => ({ meta: [{ title: 'Accept invite · Hoard' }] }),
  loader: ({ params }) => getInvitePreview({ data: { token: params.token } }),
  component: InvitePage,
});

const UNUSABLE: Record<string, string> = {
  unknown: 'This invite link is not valid.',
  used: 'This invite has already been used.',
  expired: 'This invite has expired. Ask for a new one.',
};

function InvitePage() {
  const { token } = Route.useParams();
  const invite = Route.useLoaderData();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (invite.status !== 'valid') {
    return (
      <AuthCard title="Invite">
        <p className="text-sm text-muted-foreground">{UNUSABLE[invite.status] ?? UNUSABLE.unknown}</p>
        <Button variant="outline" className="mt-4" render={<Link to="/login" />}>
          Go to sign in
        </Button>
      </AuthCard>
    );
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    setError(null);
    setPending(true);
    try {
      const res = await acceptInviteFn({
        data: { token, email, password, name: String(form.get('name') ?? '') },
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const { error: signInError } = await authClient.signIn.email({ email, password });
      await router.invalidate();
      router.history.push(signInError ? '/login' : '/');
    } catch {
      setError('Check the form: name, a valid email and a password of at least 8 characters are required.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title="Join Hoard" description="Choose a name and password to create your account.">
      <form className="grid gap-4" onSubmit={onSubmit}>
        {error ? <FormError id="invite-error">{error}</FormError> : null}
        <div className="grid gap-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" autoComplete="name" required maxLength={120} autoFocus />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            defaultValue={invite.email ?? ''}
            readOnly={Boolean(invite.email)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            aria-describedby="password-hint"
          />
          <p id="password-hint" className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        </div>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthCard>
  );
}
