import type { GroupName, Ownable, Viewer, Visibility } from '@hoard/core';
import { parseGroups } from '@hoard/auth';
import { eq, schema, type HoardDb } from '@hoard/db';

/**
 * Build a Viewer from the user table (role, groups). Unknown ids (deleted users, the `owner` placeholder id used
 * when no owner account exists yet) are plain members with no groups: they can see only what is explicitly theirs
 * or open to every signed-in user.
 */
export function loadViewerById(db: HoardDb, userId: string): Viewer {
  const row = db
    .select({ id: schema.user.id, name: schema.user.name, role: schema.user.role, groups: schema.user.groups })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .get();
  if (!row) return { id: userId, role: 'member', groups: [], name: '' };
  return { id: row.id, role: row.role === 'owner' ? 'owner' : 'member', groups: parseGroups(row.groups), name: row.name };
}

const AUDIENCE_GROUP: Partial<Record<Visibility, GroupName>> = { family: 'family', friends: 'friends' };

/**
 * The least-privileged viewer that is still inside the audience of a note with this visibility:
 * private -> the author alone; family / friends -> a member of just that group; users -> any member.
 * Synthetic ids never collide with real user ids.
 */
export function audienceViewerFor(audience: Ownable, author: Viewer): Viewer {
  if (audience.visibility === 'private') return author;
  const group = AUDIENCE_GROUP[audience.visibility];
  return { id: `audience:${audience.visibility}`, role: 'member', groups: group ? [group] : [], name: audience.visibility };
}
