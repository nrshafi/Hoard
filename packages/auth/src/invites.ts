import { and, eq, gt, isNull } from 'drizzle-orm';
import type { GroupName, Role } from '@hoard/core';
import { schema, type HoardDb } from '@hoard/db';
import type { HoardAuth } from './auth.ts';
import { createUserWithPassword } from './users.ts';

const DEFAULT_TTL_HOURS = 24 * 7;
const GROUPS: readonly GroupName[] = ['family', 'friends'];

export interface CreateInviteInput {
  createdBy: string;
  role?: Role;
  groups?: GroupName[];
  /** When set, only this email can accept the invite. */
  email?: string;
  ttlHours?: number;
}

/** Create an invite and return its token (32 random bytes, base64url). Default lifetime 7 days. */
export async function createInvite(db: HoardDb, input: CreateInviteInput): Promise<string> {
  const groups = [...new Set(input.groups ?? [])].filter((g) => GROUPS.includes(g));
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const now = Date.now();
  db.insert(schema.invites)
    .values({
      token,
      role: input.role ?? 'member',
      groups,
      email: input.email?.trim().toLowerCase() || null,
      createdBy: input.createdBy,
      createdAt: now,
      expiresAt: now + (input.ttlHours ?? DEFAULT_TTL_HOURS) * 3_600_000,
    })
    .run();
  return token;
}

export type InviteStatus = 'valid' | 'used' | 'expired' | 'unknown';

/** Inspect an invite without consuming it (for rendering the /invite/<token> page). */
export function getInviteStatus(
  db: HoardDb,
  token: string,
): { status: InviteStatus; email: string | null; role?: Role; groups?: GroupName[] } {
  const inv = db.select().from(schema.invites).where(eq(schema.invites.token, token)).get();
  if (!inv) return { status: 'unknown', email: null };
  const status: InviteStatus = inv.usedAt !== null ? 'used' : inv.expiresAt <= Date.now() ? 'expired' : 'valid';
  return { status, email: inv.email, role: inv.role, groups: inv.groups };
}

/**
 * Accept an invite: atomically claims it (single UPDATE ... WHERE unused AND unexpired), creates the user with the
 * invite's role and groups, and records `used_by`. If user creation fails the claim is released again.
 * Returns the new user id. Throws 'Invalid or expired invite' for any unusable token.
 */
export async function acceptInvite(
  auth: HoardAuth,
  db: HoardDb,
  input: { token: string; email: string; password: string; name: string },
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const now = Date.now();
  const peek = db.select().from(schema.invites).where(eq(schema.invites.token, input.token)).get();
  if (!peek || peek.usedAt !== null || peek.expiresAt <= now) throw new Error('Invalid or expired invite');
  if (peek.email && peek.email !== email) throw new Error('This invite is for a different email address');

  const claimed = db
    .update(schema.invites)
    .set({ usedAt: now })
    .where(and(eq(schema.invites.token, input.token), isNull(schema.invites.usedAt), gt(schema.invites.expiresAt, now)))
    .returning()
    .get();
  if (!claimed) throw new Error('Invalid or expired invite');

  try {
    const userId = await createUserWithPassword(auth, db, {
      email,
      password: input.password,
      name: input.name,
      role: claimed.role,
      groups: claimed.groups,
    });
    db.update(schema.invites).set({ usedBy: userId }).where(eq(schema.invites.token, input.token)).run();
    return userId;
  } catch (err) {
    db.update(schema.invites).set({ usedAt: null, usedBy: null }).where(eq(schema.invites.token, input.token)).run();
    throw err;
  }
}
