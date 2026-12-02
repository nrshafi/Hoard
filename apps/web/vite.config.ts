import { defineConfig, type Plugin } from 'vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Server code (via @hoard/db) imports `bun:sqlite` and friends. Those only exist in the Bun runtime,
 * so Vite must never try to resolve or bundle them: mark every `bun:*` (and `bun`) import external,
 * in dev SSR and in the production build. (`ssr.external` takes no regexes in Vite 8, hence a plugin.)
 */
function bunExternals(): Plugin {
  return {
    name: 'hoard:bun-externals',
    enforce: 'pre',
    resolveId(source) {
      if (source === 'bun' || source.startsWith('bun:')) {
        return { id: source, external: true };
      }
      return null;
    },
  };
}

/**
 * Server-side workspace packages run straight from source under Bun instead of going through Vite's SSR transform.
 * (@hoard/db resolves its migrations folder with `import.meta.dir`, which Vite's module runner does not provide, and
 * the worker pulls in native modules.) @hoard/reader is browser-only and stays bundled by Vite.
 */
const SERVER_PACKAGES = ['@hoard/core', '@hoard/db', '@hoard/auth', '@hoard/storage', '@hoard/markdown', '@hoard/worker'];

export default defineConfig({
  server: { port: 3000 },
  ssr: { external: SERVER_PACKAGES },
  resolve: { tsconfigPaths: true },
  plugins: [
    bunExternals(),
    tailwindcss(),
    tanstackStart(),
    // React's plugin must come after Start's plugin.
    viteReact(),
  ],
});
