import { createMiddleware, createStart } from '@tanstack/react-start';
import { buildCsp, getBaselineHeaders } from '~/lib/security-headers';

/**
 * Global request middleware: runs for SSR, server routes and server functions.
 * - Baseline security headers on every response.
 * - CSP: the root route's `headers()` sets the nonce-based CSP in production; this adds the
 *   (dev or no-nonce) CSP to anything that did not get one, such as server routes.
 */
const securityHeaders = createMiddleware().server(async ({ next }) => {
  const result = await next();
  const headers = result.response.headers;
  for (const [name, value] of Object.entries(getBaselineHeaders())) {
    headers.set(name, value);
  }
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', buildCsp());
  }
  return result;
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders],
}));
