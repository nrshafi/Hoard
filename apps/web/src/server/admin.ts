/** Owner-only admin server functions: users, invites, reindex. Every handler starts with requireOwner(). */
import { createServerFn } from '@tanstack/react-start';
import { createInvite,parseGroups } from '@hoard/auth';
import type { GroupName,Role } from '@hoard/core';
import { and,desc,eq,schema,sql } from '@hoard/db';
import { z } from 'zod';
import { getServerContext,requireOwner } from './context';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  groups: GroupName[];
}

export interface AdminInvite {
  token: string;
  role: Role;
  groups: GroupName[];
  email: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface AdminData {
  users: AdminUser[];
  invites: AdminInvite[];
}

export const getAdminData = createServerFn({ method: 'GET' }).handler(async (): Promise<AdminData> => {
  await requireOwner();
  const { db } = getServerContext();
  const users = db
    .select()
    .from(schema.user)
    .orderBy(schema.user.createdAt)
    .all()
    .map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, groups: parseGroups(u.groups) }));
  const invites = db
    .select()
    .from(schema.invites)
    .where(and(sql`${schema.invites.usedAt} IS NULL`, sql`${schema.invites.expiresAt} > ${Date.now()}`))
    .orderBy(desc(schema.invites.createdAt))
    .all()
    .map((i) => ({
      token: i.token,
      role: i.role,
      groups: i.groups,
      email: i.email,
      createdAt: i.createdAt,
      expiresAt: i.expiresAt,
    }));
  return { users, invites };
});

export const createInviteFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      role: z.enum(['member', 'owner']),
      groups: z.array(z.enum(['family', 'friends'])).max(2),
      email: z.string().trim().email().max(254).optional().or(z.literal('')),
      ttlHours: z.number().int().min(1).max(24 * 90),
    }),
  )
  .handler(async ({ data }): Promise<{ token: string; path: string }> => {
    const viewer = await requireOwner();
    const { db } = getServerContext();
    const token = await createInvite(db, {
      createdBy: viewer.id,
      role: data.role,
      groups: data.groups,
      email: data.email || undefined,
      ttlHours: data.ttlHours,
    });
    return { token, path: `/invite/${token}` };
  });

export const revokeInviteFn = createServerFn({ method: 'POST' })
  .validator(z.object({ token: z.string().min(1).max(200) }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    await requireOwner();
    const { db } = getServerContext();
    // Expire it now rather than deleting, so the audit trail (created_by) survives.
    db.update(schema.invites)
      .set({ expiresAt: Date.now() })
      .where(and(sql`${schema.invites.usedAt} IS NULL`, eq(schema.invites.token, data.token)))
      .run();
    return { ok: true };
  });

export const reindexVault = createServerFn({ method: 'POST' })
  .validator(z.object({ force: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const viewer = await requireOwner();
    const { db, paths } = getServerContext();
    // Dynamic import: the worker barrel pulls in pdf tooling and the file watcher.
    const { indexVault } = await import('@hoard/worker');
    return indexVault({ db, vaultDir: paths.vault, force: data.force ?? false, defaultOwnerId: viewer.id });
  });
