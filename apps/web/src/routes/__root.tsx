import type { ReactNode } from 'react';
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  useNavigate,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import { AppShell } from '~/components/app-shell';
import { authClient } from '~/lib/auth-client';
import { getSessionViewer } from '~/server/session';
import { ThemeProvider } from '~/components/theme-provider';
import { TooltipProvider } from '~/components/ui/tooltip';
import { Toaster } from '~/components/ui/sonner';
import { buildCsp } from '~/lib/security-headers';
import appCss from '~/styles/app.css?url';

export const Route = createRootRoute({
  // Production: nonce-based CSP. The nonce is created per request in src/router.tsx (`ssr.nonce`).
  // Dev (no nonce) and non-document responses get their CSP from the request middleware in src/start.ts.
  headers: ({ ssr }) => {
    const nonce = ssr?.nonce;
    return nonce ? { 'Content-Security-Policy': buildCsp({ isDev: false, nonce }) } : undefined;
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Hoard' },
      { name: 'color-scheme', content: 'light dark' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  // The session viewer (or null) is available to every route as `context.viewer`.
  // Routes that need a user guard with requireUser() from ~/lib/guards; server functions re-check with requireViewer().
  beforeLoad: async () => ({ viewer: await getSessionViewer() }),
  component: RootComponent,
});

/** Pages that render without the app chrome. */
const BARE_PATHS = [/^\/login\/?$/, /^\/invite\//];

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { viewer } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();

  async function signOut() {
    await authClient.signOut();
    await router.invalidate();
    await navigate({ to: '/login' });
  }
  const bare = BARE_PATHS.some((re) => re.test(pathname));
  const fullBleed = pathname.startsWith('/read/');

  return (
    <RootDocument>
      {bare ? (
        <Outlet />
      ) : (
        <AppShell viewer={viewer} onSignOut={signOut} fullBleed={fullBleed}>
          <Outlet />
        </AppShell>
      )}
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    // The theme script mutates <html class> before hydration, hence suppressHydrationWarning.
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider>
          <TooltipProvider>{children}</TooltipProvider>
          <Toaster position="bottom-right" />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
