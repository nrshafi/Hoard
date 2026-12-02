/**
 * Production server, run under Bun: `bun run build` then `bun run start`.
 *
 * Serves the built client assets from dist/client (hashed files are cached immutably) and hands every
 * other request to the TanStack Start server entry (dist/server/server.js).
 * Simplified from the official Bun example in the TanStack Start hosting docs (no in-memory asset preloading).
 *
 * Env: PORT (default 3000), HOST (default 0.0.0.0). Behind a reverse proxy you control, set HOARD_TRUST_PROXY=1.
 */
import path from 'node:path';
import { CLIENT_IP_HEADER } from '@hoard/auth';

process.env.NODE_ENV ??= 'production';

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? '0.0.0.0';
const clientDir = path.resolve(import.meta.dir, 'dist/client');

// The path is built at runtime so tsc does not require dist/ to exist.
const serverEntry = './dist/server/server.js';
const { default: handler } = (await import(serverEntry)) as {
  default: { fetch: (request: Request) => Response | Promise<Response> };
};

async function serveStatic(pathname: string): Promise<Response | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const filePath = path.join(clientDir, decoded);
  // Stay inside dist/client (blocks ../ traversal).
  if (filePath !== clientDir && !filePath.startsWith(clientDir + path.sep)) return null;
  const file = Bun.file(filePath);
  if (decoded.endsWith('/') || !(await file.exists())) return null;
  const hashed = decoded.startsWith('/assets/');
  return new Response(file, {
    headers: {
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const server = Bun.serve({
  port,
  hostname,
  async fetch(request, srv) {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const staticResponse = await serveStatic(new URL(request.url).pathname);
      if (staticResponse) return staticResponse;
    }
    // The auth rate limiter keys on the real TCP peer: drop any client-supplied value and set our own.
    const headers = new Headers(request.headers);
    headers.delete(CLIENT_IP_HEADER);
    const peer = srv.requestIP(request);
    if (peer) headers.set(CLIENT_IP_HEADER, peer.address);
    return handler.fetch(new Request(request, { headers }));
  },
});

console.log(`Hoard web listening on http://${server.hostname}:${server.port}`);
