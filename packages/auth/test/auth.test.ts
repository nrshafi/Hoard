import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createMemoryDb, schema, type DbHandle } from '@hoard/db';
import { eq } from 'drizzle-orm';
import {
  acceptInvite,
  createAuth,
  createInvite,
  createOwner,
  getInviteStatus,
  getViewer,
  parseGroups,
  resolveSecret,
  resolveTrustProxy,
  resolveTrustedOrigins,
  type HoardAuth,
} from '../src/index.ts';

const SECRET = 'test-secret-test-secret-test-secret-123456';
let h: DbHandle;
let auth: HoardAuth;

beforeEach(() => {
  h = createMemoryDb();
  auth = createAuth({ db: h.db, secret: SECRET, baseURL: 'http://localhost:3000' });
});
afterEach(() => h.close());

async function signIn(email: string, password: string) {
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  return res;
}

function cookieHeaders(res: Response): Headers {
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  return new Headers({ cookie: cookies.join('; ') });
}

describe('createOwner', () => {
  test('creates an owner who can sign in', async () => {
    const id = await createOwner(auth, h.db, { email: 'Owner@Hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
    const row = h.db.select().from(schema.user).where(eq(schema.user.id, id)).get();
    expect(row).toMatchObject({ email: 'owner@hoard.local', role: 'owner', groups: '[]' });
    const res = await signIn('owner@hoard.local', 'hoard-owner-dev');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { id: string } };
    expect(body.user.id).toBe(id);
  });

  test('wrong password and duplicate email fail', async () => {
    await createOwner(auth, h.db, { email: 'o@hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
    expect((await signIn('o@hoard.local', 'nope-nope-nope')).status).toBeGreaterThanOrEqual(400);
    await expect(createOwner(auth, h.db, { email: 'o@hoard.local', password: 'another-password', name: 'X' })).rejects.toThrow();
    await expect(createOwner(auth, h.db, { email: 'p@hoard.local', password: 'short', name: 'X' })).rejects.toThrow();
  });
});

describe('public sign-up', () => {
  test('is rejected', async () => {
    await expect(
      auth.api.signUpEmail({ body: { email: 'evil@x.com', password: 'password-12345', name: 'Evil' } }),
    ).rejects.toThrow();
    expect(h.db.select().from(schema.user).all()).toEqual([]);
  });

  test('clients cannot set role/groups via additional fields', async () => {
    await expect(
      auth.api.signUpEmail({ body: { email: 'evil@x.com', password: 'password-12345', name: 'Evil', role: 'owner' } as never }),
    ).rejects.toThrow();
  });
});

describe('invites', () => {
  async function owner() {
    return createOwner(auth, h.db, { email: 'o@hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
  }

  test('token shape and defaults', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const inv = h.db.select().from(schema.invites).get();
    expect(inv).toMatchObject({ role: 'member', groups: [], email: null, usedAt: null });
    expect(inv!.expiresAt - inv!.createdAt).toBe(7 * 24 * 3_600_000);
    expect(getInviteStatus(h.db, token).status).toBe('valid');
    expect(getInviteStatus(h.db, 'nope').status).toBe('unknown');
  });

  test('accept works once, applies role and groups, fails the second time', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId, groups: ['family'] });
    const uid = await acceptInvite(auth, h.db, { token, email: 'fam@hoard.local', password: 'hoard-family-dev', name: 'Fam' });
    expect(h.db.select().from(schema.user).where(eq(schema.user.id, uid)).get()).toMatchObject({ role: 'member', groups: '["family"]' });
    expect(h.db.select().from(schema.invites).get()).toMatchObject({ usedBy: uid });
    expect(getInviteStatus(h.db, token).status).toBe('used');
    expect((await signIn('fam@hoard.local', 'hoard-family-dev')).status).toBe(200);
    await expect(acceptInvite(auth, h.db, { token, email: 'other@hoard.local', password: 'password-12345', name: 'Other' })).rejects.toThrow('Invalid or expired');
  });

  test('expired invites fail', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId, ttlHours: -1 });
    expect(getInviteStatus(h.db, token).status).toBe('expired');
    await expect(acceptInvite(auth, h.db, { token, email: 'a@hoard.local', password: 'password-12345', name: 'A' })).rejects.toThrow('Invalid or expired');
  });

  test('email must match when the invite is bound to one; invite stays usable', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId, email: 'Bound@Hoard.local' });
    await expect(acceptInvite(auth, h.db, { token, email: 'x@hoard.local', password: 'password-12345', name: 'X' })).rejects.toThrow('different email');
    expect(getInviteStatus(h.db, token).status).toBe('valid');
    await acceptInvite(auth, h.db, { token, email: 'bound@hoard.local', password: 'password-12345', name: 'B' });
  });

  test('a failed creation releases the invite', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId });
    await expect(acceptInvite(auth, h.db, { token, email: 'o@hoard.local', password: 'password-12345', name: 'Dup' })).rejects.toThrow('already exists');
    expect(getInviteStatus(h.db, token).status).toBe('valid');
    await expect(acceptInvite(auth, h.db, { token, email: 'new@hoard.local', password: 'short', name: 'New' })).rejects.toThrow();
    expect(getInviteStatus(h.db, token).status).toBe('valid');
  });

  test('concurrent accepts: only one wins', async () => {
    const ownerId = await owner();
    const token = await createInvite(h.db, { createdBy: ownerId });
    const results = await Promise.allSettled([
      acceptInvite(auth, h.db, { token, email: 'a@hoard.local', password: 'password-12345', name: 'A' }),
      acceptInvite(auth, h.db, { token, email: 'b@hoard.local', password: 'password-12345', name: 'B' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('getViewer', () => {
  test('returns null without a session', async () => {
    expect(await getViewer(auth, new Headers())).toBeNull();
    expect(await getViewer(auth, new Headers({ cookie: 'better-auth.session_token=garbage' }))).toBeNull();
  });

  test('returns role and groups from a session cookie', async () => {
    const ownerId = await createOwner(auth, h.db, { email: 'o@hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
    const token = await createInvite(h.db, { createdBy: ownerId, groups: ['family', 'friends'] });
    const uid = await acceptInvite(auth, h.db, { token, email: 'fam@hoard.local', password: 'hoard-family-dev', name: 'Fam' });

    const member = await getViewer(auth, cookieHeaders(await signIn('fam@hoard.local', 'hoard-family-dev')));
    expect(member).toEqual({ id: uid, role: 'member', groups: ['family', 'friends'], name: 'Fam' });

    const own = await getViewer(auth, cookieHeaders(await signIn('o@hoard.local', 'hoard-owner-dev')));
    expect(own).toEqual({ id: ownerId, role: 'owner', groups: [], name: 'Owner' });
  });

  test('tolerates corrupt groups JSON', async () => {
    const id = await createOwner(auth, h.db, { email: 'o@hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
    h.db.update(schema.user).set({ groups: '{not json' }).where(eq(schema.user.id, id)).run();
    const v = await getViewer(auth, cookieHeaders(await signIn('o@hoard.local', 'hoard-owner-dev')));
    expect(v?.groups).toEqual([]);
  });

  test('parseGroups', () => {
    expect(parseGroups('["family","bogus","family"]')).toEqual(['family']);
    expect(parseGroups('{"a":1}')).toEqual([]);
    expect(parseGroups(null)).toEqual([]);
    expect(parseGroups(['friends'])).toEqual(['friends']);
  });
});

describe('cookies and secret', () => {
  test('https baseURL sets Secure session cookie; http does not; always HttpOnly + SameSite=Lax', async () => {
    await createOwner(auth, h.db, { email: 'o@hoard.local', password: 'hoard-owner-dev', name: 'Owner' });
    const httpCookie = (await signIn('o@hoard.local', 'hoard-owner-dev')).headers.getSetCookie().join('\n');
    expect(httpCookie).toMatch(/HttpOnly/i);
    expect(httpCookie).toMatch(/SameSite=Lax/i);
    expect(httpCookie).not.toMatch(/Secure/i);

    const secure = createAuth({ db: h.db, secret: SECRET, baseURL: 'https://hoard.example.com' });
    const res = await secure.api.signInEmail({ body: { email: 'o@hoard.local', password: 'hoard-owner-dev' }, asResponse: true });
    const c = res.headers.getSetCookie().join('\n');
    expect(c).toMatch(/Secure/i);
    expect(c).toMatch(/HttpOnly/i);
  });

  test('resolveSecret', () => {
    expect(resolveSecret({ BETTER_AUTH_SECRET: 'abc' })).toBe('abc');
    expect(() => resolveSecret({ NODE_ENV: 'production' })).toThrow();
    expect(resolveSecret({ NODE_ENV: 'development' }).length).toBeGreaterThanOrEqual(32);
  });
});

describe('rate limiting and trusted origins', () => {
  function signInRequest(headers: Record<string, string>) {
    return new Request('http://localhost:3000/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...headers },
      body: JSON.stringify({ email: 'nobody@hoard.local', password: 'wrong-password' }),
    });
  }

  test('a spoofed x-forwarded-for does not buy a fresh rate-limit bucket by default', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await auth.handler(signInRequest({ 'x-forwarded-for': `203.0.113.${i + 1}` }));
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    expect(statuses.slice(5).every((s) => s === 429)).toBe(true);
  });

  test('HOARD_TRUST_PROXY=1 keys the limit on x-forwarded-for', async () => {
    const trusted = createAuth({ db: h.db, secret: SECRET, baseURL: 'http://localhost:3000', env: { HOARD_TRUST_PROXY: '1' } });
    // distinct client addresses behind the proxy: none is limited
    for (let i = 0; i < 8; i++) {
      const res = await trusted.handler(signInRequest({ 'x-forwarded-for': `198.51.100.${i + 1}` }));
      expect(res.status).not.toBe(429);
    }
    // one client address: limited after 5
    const same: number[] = [];
    for (let i = 0; i < 7; i++) same.push((await trusted.handler(signInRequest({ 'x-forwarded-for': '198.51.100.200' }))).status);
    expect(same.slice(5).every((s) => s === 429)).toBe(true);
  });

  test('the production client-IP header (set by server.ts) gives each address its own bucket', async () => {
    for (let i = 0; i < 8; i++) {
      const res = await auth.handler(signInRequest({ 'x-hoard-client-ip': `192.0.2.${i + 1}` }));
      expect(res.status).not.toBe(429);
    }
  });

  test('HOARD_TRUSTED_ORIGINS adds origins next to baseURL', async () => {
    const withLan = createAuth({
      db: h.db,
      secret: SECRET,
      baseURL: 'http://localhost:3000',
      env: { HOARD_TRUSTED_ORIGINS: ' http://nas.lan:3000/ , not a url, https://hoard.example.ts.net ' },
    });
    // Better Auth skips its origin check under NODE_ENV=test, so assert on the configuration it will enforce.
    const trusted = async (a: HoardAuth) => (await a.$context).trustedOrigins;
    expect(await trusted(withLan)).toEqual(['http://localhost:3000', 'http://nas.lan:3000', 'https://hoard.example.ts.net']);
    expect(await trusted(auth)).toEqual(['http://localhost:3000']);
  });

  test('env parsers', () => {
    expect(resolveTrustProxy({})).toBe(false);
    expect(resolveTrustProxy({ HOARD_TRUST_PROXY: '1' })).toBe(true);
    expect(resolveTrustProxy({ HOARD_TRUST_PROXY: '0' })).toBe(false);
    expect(resolveTrustedOrigins({ HOARD_TRUSTED_ORIGINS: 'http://a.lan:3000/path, https://*.ts.net,,' })).toEqual([
      'http://a.lan:3000',
      'https://*.ts.net',
    ]);
  });
});
