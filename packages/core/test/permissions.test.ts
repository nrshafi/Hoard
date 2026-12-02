import { describe, expect, test } from 'bun:test';
import { canEdit, canView, type GroupName, type Role, type Viewer, type Visibility } from '../src/index';

const visibilities: Visibility[] = ['private', 'family', 'friends', 'users'];
const roles: Role[] = ['owner', 'member'];
const groupSets: GroupName[][] = [[], ['family'], ['friends'], ['family', 'friends']];

function expectedView(role: Role, groups: GroupName[], owns: boolean, shared: boolean, vis: Visibility): boolean {
  if (role === 'owner') return true;
  if (owns) return true;
  if (shared) return true;
  if (vis === 'private') return false;
  if (vis === 'users') return true;
  return groups.includes(vis);
}

describe('canView', () => {
  test('null viewer sees nothing, even public-ish items', () => {
    for (const visibility of visibilities) {
      expect(canView(null, { ownerId: 'a', visibility })).toBe(false);
      expect(canView(null, { ownerId: 'a', visibility, sharedWith: ['x'] })).toBe(false);
    }
  });

  const cases: [string, Viewer, boolean, boolean, Visibility, boolean][] = [];
  for (const role of roles)
    for (const groups of groupSets)
      for (const owns of [true, false])
        for (const shared of [true, false])
          for (const vis of visibilities)
            cases.push([
              `${role} groups=[${groups}] owns=${owns} shared=${shared} vis=${vis}`,
              { id: 'me', role, groups, name: 'Me' },
              owns,
              shared,
              vis,
              expectedView(role, groups, owns, shared, vis),
            ]);

  test.each(cases)('%s', (_name, viewer, owns, shared, visibility, expected) => {
    const item = {
      ownerId: owns ? 'me' : 'someone-else',
      visibility,
      ...(shared ? { sharedWith: ['zed', 'me'] } : { sharedWith: ['zed'] }),
    };
    expect(canView(viewer, item)).toBe(expected);
  });

  test('missing sharedWith is fine', () => {
    const v: Viewer = { id: 'me', role: 'member', groups: [], name: 'm' };
    expect(canView(v, { ownerId: 'o', visibility: 'users' })).toBe(true);
    expect(canView(v, { ownerId: 'o', visibility: 'private' })).toBe(false);
  });
});

describe('canEdit', () => {
  test('null viewer cannot edit', () => {
    expect(canEdit(null, { ownerId: 'a', visibility: 'users' })).toBe(false);
  });
  test.each(
    roles.flatMap((role) =>
      [true, false].flatMap((owns) =>
        visibilities.map((vis) => [role, owns, vis, role === 'owner' || owns] as const),
      ),
    ),
  )('role=%s owns=%s vis=%s -> %s', (role, owns, visibility, expected) => {
    const viewer: Viewer = { id: 'me', role, groups: ['family', 'friends'], name: 'Me' };
    const item = { ownerId: owns ? 'me' : 'other', visibility, sharedWith: ['me'] };
    expect(canEdit(viewer, item)).toBe(expected);
  });
});
