import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { schema, type HoardDb } from '@hoard/db';

const DEV_SECRET = 'hoard-dev-secret-do-not-use-in-production-0123456789';

/**
 * Better Auth secret: BETTER_AUTH_SECRET, or (only when NODE_ENV !== 'production') a fixed dev fallback with a warning.
 */
export function resolveSecret(env: Record<string, string | undefined> = process.env): string {
  const secret = env.BETTER_AUTH_SECRET?.trim();
  if (secret) return secret;
  if (env.NODE_ENV === 'production') throw new Error('BETTER_AUTH_SECRET must be set in production');
  console.warn('[hoard/auth] BETTER_AUTH_SECRET is not set; using an insecure development secret.');
  return DEV_SECRET;
}

/**
 * Header the production server (apps/web/server.ts) sets from the TCP peer address after deleting whatever the client
 * sent. Better Auth reads the client IP for rate limiting from it, never from forwarding headers, unless
 * HOARD_TRUST_PROXY=1.
 */
export const CLIENT_IP_HEADER = 'x-hoard-client-ip';

/** HOARD_TRUST_PROXY=1 (or "true"): a reverse proxy you control sets x-forwarded-for, so use it as the client IP. */
export function resolveTrustProxy(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.HOARD_TRUST_PROXY?.trim().toLowerCase();
  return v === '1' || v === 'true';
}

/**
 * Origins allowed to submit auth requests besides baseURL's own, from HOARD_TRUSTED_ORIGINS (comma-separated, e.g.
 * "http://nas.lan:3000,https://hoard.tailnet.ts.net"). Entries that are not valid URLs are dropped unless they
 * contain a wildcard, which Better Auth understands.
 */
export function resolveTrustedOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const out: string[] = [];
  for (const raw of (env.HOARD_TRUSTED_ORIGINS ?? '').split(',')) {
    const entry = raw.trim();
    if (!entry) continue;
    if (entry.includes('*')) {
      out.push(entry);
      continue;
    }
    try {
      out.push(new URL(entry).origin);
    } catch {
      console.warn(`[hoard/auth] Ignoring invalid HOARD_TRUSTED_ORIGINS entry "${entry}"`);
    }
  }
  return out;
}

export interface CreateAuthOptions {
  db: HoardDb;
  secret: string;
  baseURL: string;
  /** Environment to read HOARD_TRUST_PROXY and HOARD_TRUSTED_ORIGINS from (default process.env). */
  env?: Record<string, string | undefined>;
}

/**
 * Better Auth instance: email + password, public sign-up disabled (users are created through
 * createOwner / acceptInvite, which use Better Auth's internal adapter), built-in rate limiting,
 * and `role` / `groups` user fields that clients cannot set.
 * Mount `auth.handler` at `/api/auth/*`.
 */
export function createAuth(opts: CreateAuthOptions) {
  const secure = opts.baseURL.startsWith('https://');
  const env = opts.env ?? process.env;
  // baseURL's own origin is always trusted by Better Auth; these come on top of it.
  const trustedOrigins = resolveTrustedOrigins(env);
  return betterAuth({
    appName: 'Hoard',
    baseURL: opts.baseURL,
    trustedOrigins,
    secret: opts.secret,
    database: drizzleAdapter(opts.db, {
      provider: 'sqlite',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    user: {
      additionalFields: {
        role: { type: 'string', required: false, defaultValue: 'member', input: false },
        groups: { type: 'string', required: false, defaultValue: '[]', input: false },
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: 'memory',
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
      },
    },
    advanced: {
      // Rate limits are keyed by client IP. x-forwarded-for is client-controlled unless a proxy you run sets it, so it
      // is ignored by default (a spoofed value would give every request a fresh bucket).
      ipAddress: {
        ipAddressHeaders: resolveTrustProxy(env) ? ['x-forwarded-for'] : [CLIENT_IP_HEADER],
      },
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure },
    },
  });
}

export type HoardAuth = ReturnType<typeof createAuth>;
