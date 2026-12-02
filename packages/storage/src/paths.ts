import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface HoardPaths {
  root: string;
  vault: string;
  library: string;
  db: string;
  derived: string;
}

/** Walk up from `start` to the first directory whose package.json declares "workspaces". */
export function findRepoRoot(start: string = import.meta.dir): string {
  let dir = resolve(start);
  for (;;) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, 'utf8')) as { workspaces?: unknown }).workspaces) return dir;
      } catch {
        // unreadable package.json: keep walking
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not find the repo root above ${start}`);
    dir = parent;
  }
}

export function getPaths(env: Record<string, string | undefined> = process.env): HoardPaths {
  const configured = env.HOARD_DATA_DIR?.trim();
  // Relative paths resolve from the repo root: scripts run from different package directories (apps/web,
  // apps/worker), so resolving from the working directory would give each one a different data dir.
  const root = configured ? resolve(findRepoRoot(), configured) : join(findRepoRoot(), 'data');
  return {
    root,
    vault: join(root, 'vault'),
    library: join(root, 'library'),
    db: join(root, 'db', 'hoard.sqlite'),
    derived: join(root, 'derived'),
  };
}
