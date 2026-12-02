/**
 * Session and invite server functions.
 * `getSessionViewer` feeds the root route's router context; the invite functions back /invite/$token.
 */
import { createServerFn } from '@tanstack/react-start';
import { acceptInvite,getInviteStatus } from '@hoard/auth';
import type { GroupName,Role } from '@hoard/core';
import { z } from 'zod';
import { getOptionalViewer,getServerContext } from './context';

export interface SessionViewer {
  id: string;
  name: string;
  role: Role;
  groups: GroupName[];
}

export const getSessionViewer = createServerFn({ method: 'GET' }).handler(async (): Promise<SessionViewer | null> => {
  const viewer = await getOptionalViewer();
  return viewer ? { id: viewer.id, name: viewer.name, role: viewer.role, groups: viewer.groups } : null;
});

const tokenSchema = z.object({ token: z.string().min(1).max(200) });

/** Public (the token is the capability). Does not reveal anything beyond what the invite page needs. */
export const getInvitePreview = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(async ({ data }) => {
    const { db } = getServerContext();
    const s = getInviteStatus(db, data.token);
    return { status: s.status, email: s.status === 'valid' ? s.email : null };
  });

const acceptSchema = z.object({
  token: z.string().min(1).max(200),
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Enter a valid email address').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

/** Creates the user from the invite. The client then signs in with the Better Auth client. */
export const acceptInviteFn = createServerFn({ method: 'POST' })
  .validator(acceptSchema)
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { auth, db } = getServerContext();
    try {
      await acceptInvite(auth, db, data);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not accept the invite' };
    }
  });
