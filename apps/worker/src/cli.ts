import { parseArgs } from 'node:util';
import { createInvite, createOwner } from '@hoard/auth';
import type { GroupName, Role, Visibility } from '@hoard/core';
import { findOwnerUser, openWorkerContext } from './context.ts';
import { indexVault } from './indexer/indexVault.ts';
import { watchVault } from './indexer/watch.ts';
import { importPdf } from './library/importPdf.ts';
import { seed } from './seed/index.ts';

const VALID_VISIBILITIES = new Set<Visibility>(['private', 'family', 'friends', 'users']);
const VALID_ROLES = new Set<Role>(['owner', 'member']);
const VALID_GROUPS = new Set<GroupName>(['family', 'friends']);

function usage(): string {
  return [
    'Usage: bun run apps/worker/src/cli.ts <command> [options]',
    '',
    'Commands:',
    '  index [--force]                                    Index the vault into SQLite',
    '  watch                                              Watch the vault for changes (300 ms debounce)',
    '  import-pdf <file> --citekey k --title t --author a Import a PDF into the library',
    '    [--year N] [--edition-label l] [--isbn s] [--publisher p] [--language l] [--visibility v]',
    '  create-owner --email e --password p --name n       Create the archive owner account',
    '  invite [--role member] [--groups family,friends] [--email e] [--ttl-hours N]',
    '                                                     Create an invite link',
    '  seed                                               Seed sample vault, PDFs, anchors, and accounts',
  ].join('\n');
}

function requireString(val: string | undefined, flag: string): string {
  const trimmed = val?.trim();
  if (!trimmed) throw new Error(`Missing required option ${flag}`);
  return trimmed;
}

async function runIndex(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { force: { type: 'boolean', default: false } },
    allowPositionals: false,
  });
  const ctx = openWorkerContext();
  try {
    const res = await indexVault({
      db: ctx.db,
      vaultDir: ctx.paths.vault,
      force: values.force,
    });
    console.log(
      `Indexed vault (${ctx.paths.vault}): ${res.indexed} indexed, ${res.skipped} unchanged, ${res.deleted} deleted, ${res.reRendered} backlink re-rendered (${res.totalFiles} files total).`,
    );
  } finally {
    ctx.close();
  }
}

async function runWatch(): Promise<void> {
  const ctx = openWorkerContext();
  const initial = await indexVault({ db: ctx.db, vaultDir: ctx.paths.vault });
  console.log(
    `Initial scan (${ctx.paths.vault}): ${initial.indexed} indexed, ${initial.skipped} unchanged, ${initial.deleted} deleted.`,
  );

  const handle = await watchVault({
    db: ctx.db,
    vaultDir: ctx.paths.vault,
    onIndexed(results) {
      for (const r of results) {
        if (r.status === 'unchanged' || r.status === 'ignored') continue;
        const extra = r.reRendered.length > 0 ? ` (re-rendered ${r.reRendered.length} linking note(s))` : '';
        console.log(`[watch] ${r.status}: ${r.path}${extra}`);
      }
    },
    onError(err) {
      console.error('[watch] error:', err);
    },
  });

  console.log(`Watching ${ctx.paths.vault} using ${handle.backend} backend. Press Ctrl+C to stop.`);

  await new Promise<void>((resolve) => {
    const shutdown = async () => {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      await handle.close();
      ctx.close();
      resolve();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}

async function runImportPdf(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      citekey: { type: 'string' },
      title: { type: 'string' },
      author: { type: 'string', multiple: true },
      year: { type: 'string' },
      'edition-label': { type: 'string' },
      isbn: { type: 'string' },
      publisher: { type: 'string' },
      language: { type: 'string' },
      visibility: { type: 'string' },
    },
    allowPositionals: true,
  });

  const filePath = positionals[0];
  if (!filePath) throw new Error('Missing <file> positional argument for import-pdf');
  const citekey = requireString(values.citekey, '--citekey');
  const title = requireString(values.title, '--title');
  const authors = (values.author ?? []).map((a) => a.trim()).filter(Boolean);
  if (authors.length === 0) throw new Error('Missing required option --author');

  // No default: an existing edition keeps its visibility unless --visibility is passed; a new one starts private.
  let visibility: Visibility | undefined;
  if (values.visibility !== undefined) {
    visibility = values.visibility.trim() as Visibility;
    if (!VALID_VISIBILITIES.has(visibility)) {
      throw new Error(`Invalid --visibility "${visibility}" (expected private|family|friends|users)`);
    }
  }

  let year: number | undefined;
  if (values.year !== undefined) {
    const parsed = Number.parseInt(values.year, 10);
    if (!Number.isFinite(parsed)) throw new Error(`Invalid --year "${values.year}"`);
    year = parsed;
  }

  const ctx = openWorkerContext();
  try {
    const res = await importPdf({
      db: ctx.db,
      libraryDir: ctx.paths.library,
      vaultDir: ctx.paths.vault,
      filePath,
      citekey,
      title,
      authors,
      year,
      editionLabel: values['edition-label'],
      isbn: values.isbn,
      publisher: values.publisher,
      language: values.language,
      visibility,
    });
    const verb = res.updatedExistingEdition ? 'Updated' : 'Imported';
    console.log(
      `${verb} "${title}" [@${res.citekey}] -> ${res.filePath} (edition=${res.editionId}, pages=${res.pageCount}, reindexedNotes=${res.reindexedNotes})`,
    );
  } finally {
    ctx.close();
  }
}

async function runCreateOwner(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: 'string' },
      password: { type: 'string' },
      name: { type: 'string' },
    },
    allowPositionals: false,
  });

  const email = requireString(values.email, '--email');
  const password = requireString(values.password, '--password');
  const name = requireString(values.name, '--name');

  const ctx = openWorkerContext();
  try {
    const id = await createOwner(ctx.auth, ctx.db, { email, password, name });
    console.log(`Created owner user ${email.toLowerCase()} (id=${id}).`);
  } finally {
    ctx.close();
  }
}

async function runInvite(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      role: { type: 'string', default: 'member' },
      groups: { type: 'string' },
      email: { type: 'string' },
      'ttl-hours': { type: 'string' },
    },
    allowPositionals: false,
  });

  const role = (values.role ?? 'member').trim() as Role;
  if (!VALID_ROLES.has(role)) {
    throw new Error(`Invalid --role "${role}" (expected owner|member)`);
  }

  const groups: GroupName[] = [];
  if (values.groups) {
    for (const part of values.groups.split(',')) {
      const g = part.trim() as GroupName;
      if (!g) continue;
      if (!VALID_GROUPS.has(g)) {
        throw new Error(`Invalid group "${g}" (expected family|friends)`);
      }
      if (!groups.includes(g)) groups.push(g);
    }
  }

  let ttlHours: number | undefined;
  if (values['ttl-hours'] !== undefined) {
    const parsed = Number.parseFloat(values['ttl-hours']);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`Invalid --ttl-hours "${values['ttl-hours']}"`);
    }
    ttlHours = parsed;
  }

  const ctx = openWorkerContext();
  try {
    const owner = findOwnerUser(ctx.db);
    if (!owner) {
      throw new Error('No owner user found; run create-owner or seed first.');
    }
    const token = await createInvite(ctx.db, {
      createdBy: owner.id,
      role,
      groups,
      email: values.email,
      ttlHours,
    });
    console.log(`${ctx.baseUrl}/invite/${token}`);
  } finally {
    ctx.close();
  }
}

async function runSeed(): Promise<void> {
  const ctx = openWorkerContext();
  try {
    const res = await seed(ctx);
    console.log('Seed complete.');
    console.log(`Data directory: ${ctx.paths.root}`);
    console.log('Accounts:');
    console.log(`  owner:  ${res.owner.email} / ${res.owner.password} (${res.owner.created ? 'created' : 'existing'})`);
    console.log(`  family: ${res.family.email} / ${res.family.password} (${res.family.created ? 'created' : 'existing'})`);
    console.log('Books:');
    for (const b of res.books) {
      console.log(`  [@${b.citekey}] "${b.title}" (edition=${b.editionId}, pages=${b.pageCount}, visibility=${b.visibility})`);
    }
    console.log('Anchors:');
    for (const a of res.anchors) {
      console.log(`  [@${a.citekey}#${a.id}] pageIndex=${a.pageIndex} (p. ${a.pageLabel ?? '?'}, ¶${a.paragraph ?? '?'}) (${a.created ? 'created' : 'existing'})`);
    }
    console.log(
      `Vault: ${res.vault.totalNotes} notes (${res.vault.filesWritten} files written), index -> ${res.indexResult.indexed} indexed, ${res.indexResult.skipped} unchanged, ${res.indexResult.deleted} deleted.`,
    );
  } finally {
    ctx.close();
  }
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(usage());
    process.exit(cmd ? 0 : 1);
  }

  switch (cmd) {
    case 'index':
      await runIndex(rest);
      break;
    case 'watch':
      await runWatch();
      break;
    case 'import-pdf':
      await runImportPdf(rest);
      break;
    case 'create-owner':
      await runCreateOwner(rest);
      break;
    case 'invite':
      await runInvite(rest);
      break;
    case 'seed':
      await runSeed();
      break;
    default:
      console.error(`Unknown command: ${cmd}\n\n${usage()}`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
