/**
 * Fails when server-only code leaks into the browser bundle (run after `vite build`).
 * Cause seen before: a src/server/*.ts file that mixes createServerFn exports with top-level helpers. TanStack Start
 * strips handler bodies from the client build, but keeps other top-level code and its imports. Put helpers in
 * src/server/*-core.ts and import them only from inside handlers.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MARKERS = ['bun:sqlite', 'drizzle-orm', 'better-auth/adapters', 'node:fs'];
const root = join(import.meta.dir, '..', 'dist', 'client');

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (p.endsWith('.js') || p.endsWith('.mjs')) yield p;
  }
}

const hits: string[] = [];
for (const file of walk(root)) {
  const text = readFileSync(file, 'utf8');
  for (const m of MARKERS) if (text.includes(m)) hits.push(`${file}: ${m}`);
}
if (hits.length) {
  console.error('Server-only code found in the client bundle:\n' + hits.join('\n'));
  process.exit(1);
}
console.log('Client bundle is clean.');
