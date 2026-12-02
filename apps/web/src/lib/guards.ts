import { notFound, redirect } from '@tanstack/react-router';
import type { SessionViewer } from '~/server/session';

/** Only same-origin relative paths are valid redirect targets (blocks open redirects such as `//evil.com`). */
export function safeRedirectPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return undefined;
  return value;
}

type GuardCtx = { context: { viewer: SessionViewer | null }; location: { href: string } };

/** Route `beforeLoad` guard: signed-out visitors go to /login and come back afterwards. */
export function requireUser(ctx: GuardCtx): SessionViewer {
  const { viewer } = ctx.context;
  if (!viewer) throw redirect({ to: '/login', search: { redirect: ctx.location.href } });
  return viewer;
}

/** Owner-only pages: signed-out -> /login, members -> 404. */
export function requireOwnerUser(ctx: GuardCtx): SessionViewer {
  const viewer = requireUser(ctx);
  if (viewer.role !== 'owner') throw notFound();
  return viewer;
}
