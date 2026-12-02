import { eq } from 'drizzle-orm';
import type { GroupName, Role } from '@hoard/core';
import { schema, type HoardDb } from '@hoard/db';
import type { HoardAuth } from './auth.ts';

const MIN_PASSWORD = 8;

export interface NewUserInput {
  email: string;
  password: string;
  name: string;
  role: Role;
  groups: GroupName[];
}

/**
 * Create a credential user server-side. Public sign-up is disabled in Better Auth, so this goes through
 * its internal adapter and password hasher (same result as the sign-up endpoint). Returns the user id.
 */
export async function createUserWithPassword(auth: HoardAuth, db: HoardDb, input: NewUserInput): Promise<string> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes('@')) throw new Error('Invalid email');
  if (input.password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  if (!input.name.trim()) throw new Error('Name is required');
  const existing = db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email)).get();
  if (existing) throw new Error('A user with that email already exists');

  const ctx = await auth.$context;
  const hash = await ctx.password.hash(input.password);
  const user = await ctx.internalAdapter.createUser({
    email,
    name: input.name.trim(),
    emailVerified: true,
    role: input.role,
    groups: JSON.stringify(input.groups),
  }, { method: 'email-password' });
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: user.id,
    password: hash,
  });
  return user.id;
}

/** Create the archive owner (role `owner`). Returns the user id. */
export async function createOwner(
  auth: HoardAuth,
  db: HoardDb,
  input: { email: string; password: string; name: string },
): Promise<string> {
  return createUserWithPassword(auth, db, { ...input, role: 'owner', groups: [] });
}
