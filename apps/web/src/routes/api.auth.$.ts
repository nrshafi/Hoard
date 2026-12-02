import { createFileRoute } from '@tanstack/react-router';
import { CLIENT_IP_HEADER } from '@hoard/auth';
import { getServerContext } from '~/server/context';

/**
 * Only the production server (server.ts) may set the client-IP header, from the socket. Anywhere else (vite dev) a
 * client could send it, so it is removed and Better Auth falls back to its shared development bucket.
 */
function forAuth(request: Request): Request {
  if (process.env.NODE_ENV === 'production' || !request.headers.has(CLIENT_IP_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  return new Request(request, { headers });
}

/** Better Auth mounted at /api/auth/* (sign-in, sign-out, session). */
export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => getServerContext().auth.handler(forAuth(request)),
      POST: ({ request }) => getServerContext().auth.handler(forAuth(request)),
    },
  },
});
