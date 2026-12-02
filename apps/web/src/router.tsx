import { createRouter } from '@tanstack/react-router';
import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { createNonce } from '~/lib/security-headers';
import { routeTree } from './routeTree.gen';

// Production only: one CSP nonce per SSR request. TanStack applies it to its inline hydration scripts and
// <ScriptOnce>, and the root route's `headers()` puts the same nonce in the CSP header. getRouter() runs more than
// once per request, so the nonce is memoised on the Request object (otherwise header and markup would disagree).
// In dev the CSP allows 'unsafe-inline' (a nonce would disable that), so no nonce is created.
const nonces = new WeakMap<Request, string>();

const getSsrOptions = createIsomorphicFn().server(() => {
  if (!import.meta.env.PROD) return undefined;
  const request = getRequest();
  let nonce = nonces.get(request);
  if (!nonce) {
    nonce = createNonce();
    nonces.set(request, nonce);
  }
  return { nonce };
});

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    ssr: getSsrOptions(),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
