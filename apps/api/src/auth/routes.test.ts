import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery staple';

type Db = typeof import('../db/client.js')['db'];

let app: FastifyInstance;
let db: Db;

function cookieHeader(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw];
  const sid = list.find((c) => typeof c === 'string' && c.startsWith('sid='));
  if (typeof sid !== 'string') throw new Error('no sid cookie set');
  return sid;
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();

  const { authPlugin, authRequired } = await import('./routes.js');
  app = Fastify();
  await app.register(authPlugin);
  app.get('/api/protected', { preHandler: authRequired }, async (req) => ({
    userId: req.user?.id,
  }));
  await app.ready();
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`truncate session, app_user, household cascade`);
  const { hashPassword } = await import('./password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('./seed.js');
  await seedOwner();
});

describe('COOKIE_SECURE', () => {
  const original = process.env.COOKIE_SECURE;
  afterEach(() => {
    if (original === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = original;
  });

  async function loginAndLogout(): Promise<{ set: string; cleared: string }> {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    const set = cookieHeader(login);
    const out = await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie: set.split(';')[0] },
    });
    return { set, cleared: cookieHeader(out) };
  }

  it.each([
    ['unset', undefined, true],
    ['false', 'false', false],
    [' FALSE ', ' FALSE ', false],
    ['garbage', 'garbage', true],
    ['true', 'true', true],
  ])('COOKIE_SECURE %s', async (_label, value, secure) => {
    if (value === undefined) delete process.env.COOKIE_SECURE;
    else process.env.COOKIE_SECURE = value;
    const { set, cleared } = await loginAndLogout();
    for (const c of [set, cleared]) {
      expect(/;\s*Secure/i.test(c)).toBe(secure);
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(/SameSite=Lax/i);
    }
  });
});

describe('POST /api/session', () => {
  it('returns 200 and a secure session cookie for the correct password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const cookie = cookieHeader(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);

    // The DB stores the SHA-256 of the token, never the raw token.
    const token = decodeURIComponent(cookie.split(';')[0].slice('sid='.length));
    const rows = await db.execute(sql`select id from session`);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].id).toBe(createHash('sha256').update(token).digest('hex'));
    expect(rows.rows[0].id).not.toBe(token);
  });

  it('returns 401 for a wrong password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: 'wrong password' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('returns the same 401 for an unknown email', async () => {
    const wrongPw = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: 'wrong password' },
    });
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'nobody@example.test', password: 'wrong password' },
    });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.body).toBe(wrongPw.body);
  });

  it('returns 400 for a malformed body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('authRequired', () => {
  it('returns 401 without a cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/protected' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 with an invalid cookie', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/protected',
      headers: { cookie: 'sid=not-a-real-token' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 for an expired session', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    const cookie = cookieHeader(login).split(';')[0];
    await db.execute(sql`update session set expires_at = now() - interval '1 second'`);
    const res = await app.inject({
      method: 'GET',
      url: '/api/protected',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(401);
  });

  it('allows the request with a valid session cookie', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    const cookie = cookieHeader(login).split(';')[0];
    const res = await app.inject({
      method: 'GET',
      url: '/api/protected',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().userId).toEqual(expect.any(String));
  });
});

describe('DELETE /api/session', () => {
  it('clears the cookie and invalidates the session', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    const cookie = cookieHeader(login).split(';')[0];

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(204);
    const cleared = cookieHeader(res);
    expect(cleared).toMatch(/^sid=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect(cleared).toMatch(/HttpOnly/i);
    expect(cleared).toMatch(/Secure/i);
    expect(cleared).toMatch(/SameSite=Lax/i);

    const rows = await db.execute(sql`select count(*)::int as n from session`);
    expect(rows.rows[0].n).toBe(0);

    const after = await app.inject({
      method: 'GET',
      url: '/api/protected',
      headers: { cookie },
    });
    expect(after.statusCode).toBe(401);
  });
});

describe('seedOwner', () => {
  it('does nothing when a user already exists', async () => {
    const { seedOwner } = await import('./seed.js');
    await seedOwner();
    const rows = await db.execute(sql`select count(*)::int as n from app_user`);
    expect(rows.rows[0].n).toBe(1);
  });

  it('throws when no user exists and env vars are missing', async () => {
    await db.execute(sql`truncate session, app_user, household cascade`);
    const saved = process.env.OWNER_PASSWORD_HASH;
    delete process.env.OWNER_PASSWORD_HASH;
    try {
      const { seedOwner } = await import('./seed.js');
      await expect(seedOwner()).rejects.toThrow(/OWNER_EMAIL and OWNER_PASSWORD_HASH/);
    } finally {
      process.env.OWNER_PASSWORD_HASH = saved;
    }
  });

  it('creates an owner in a household', async () => {
    const rows = await db.execute(
      sql`select u.role, h.name from app_user u join household h on h.id = u.household_id`,
    );
    expect(rows.rows).toEqual([{ role: 'owner', name: 'Household' }]);
  });
});

describe('GET /api/session', () => {
  it('returns the current user for a valid session cookie', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: EMAIL, password: PASSWORD },
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: cookieHeader(login).split(';')[0] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.email).toBe(EMAIL);
    expect(body.role).toBeTypeOf('string');
    expect(body.householdId).toBeTypeOf('string');
  });

  it('returns 401 without a cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/session' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 for an unknown token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: 'sid=bogus' },
    });
    expect(res.statusCode).toBe(401);
  });
});
