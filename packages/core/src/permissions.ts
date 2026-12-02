export type Visibility = 'private' | 'family' | 'friends' | 'users';
export type Role = 'owner' | 'member';
export type GroupName = 'family' | 'friends';
export interface Viewer {
  id: string;
  role: Role;
  groups: GroupName[];
  name: string;
}
export interface Ownable {
  ownerId: string;
  visibility: Visibility;
  sharedWith?: string[];
}

export function canView(viewer: Viewer | null, item: Ownable): boolean {
  if (!viewer) return false;
  if (viewer.role === 'owner') return true;
  if (item.ownerId === viewer.id) return true;
  if (item.sharedWith?.includes(viewer.id)) return true;
  switch (item.visibility) {
    case 'users':
      return true;
    case 'family':
      return viewer.groups.includes('family');
    case 'friends':
      return viewer.groups.includes('friends');
    default:
      return false;
  }
}

export function canEdit(viewer: Viewer | null, item: Ownable): boolean {
  if (!viewer) return false;
  return viewer.role === 'owner' || item.ownerId === viewer.id;
}
