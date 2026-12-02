import { useState, type FormEvent } from 'react';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { AuthCard, FormError } from '~/components/auth/auth-card';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { authClient } from '~/lib/auth-client';
import { safeRedirectPath } from '~/lib/guards';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const target = safeRedirectPath(search.redirect);
    return target ? { redirect: target } : {};
  },
  beforeLoad: ({ context, search }) => {
    if (context.viewer) throw redirect({ href: search.redirect ?? '/' });
  },
  head: () => ({ meta: [{ title: 'Sign in · Hoard' }] }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect: target } = Route.useSearch();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError(null);
    setPending(true);
    try {
      const { error: authError } = await authClient.signIn.email({
        email: String(form.get('email') ?? '').trim(),
        password: String(form.get('password') ?? ''),
      });
      if (authError) {
        setError(
          authError.status === 429
            ? 'Too many attempts. Wait a minute and try again.'
            : 'Incorrect email or password.',
        );
        return;
      }
      await router.invalidate();
      router.history.push(target ?? '/');
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title="Sign in" description="Use the email address and password for your Hoard account.">
      <form className="grid gap-4" onSubmit={onSubmit} aria-describedby={error ? 'login-error' : undefined}>
        {error ? <FormError id="login-error">{error}</FormError> : null}
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthCard>
  );
}
