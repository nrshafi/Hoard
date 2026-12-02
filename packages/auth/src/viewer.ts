import type { GroupName, Role, Viewer } from '@hoard/core';
import type { HoardAuth } from './auth.ts';

const GROUPS: readonly string[] = ['family', 'friends'];

/** Parse the `groups` JSON text column defensively: anything unexpected yields []. Unknown names are dropped. */
export function parseGroups(raw: unknown): GroupName[] {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((g): g is GroupName => typeof g === 'string' && GROUPS.includes(g)))];
}

/** Resolve the Better Auth session in `headers` (cookie) to a Viewer, or null when signed out. */
export async function getViewer(auth: HoardAuth, headers: Headers): Promise<Viewer | null> {
  const session = await auth.api.getSession({ headers });
  if (!session?.user) return null;
  const u = session.user as { id: string; name: string; role?: unknown; groups?: unknown };
  const role: Role = u.role === 'owner' ? 'owner' : 'member';
  return { id: u.id, name: u.name, role, groups: parseGroups(u.groups) };
}
