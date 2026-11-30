import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

type Db = typeof import('./db/client.js')['db'];
let db: Db;

beforeAll(async () => {
  const client = await import('./db/client.js');
  db = client.db;
  await client.runMigrations();
});

async function build(): Promise<FastifyInstance> {
  const { buildServer } = await import('./server.js');
  const app = buildServer([
    async (api) => {
      api.get('/probe', async () => ({ probe: true }));
      api.post(
        '/probe-body',
        {
          schema: {
            body: {
              type: 'object',
              required: ['x'],
              properties: { x: { type: 'string' } },
            },
          },
        },
        async () => ({ ok: true }),
      );
    },
  ]);
  await app.ready();
  return app;
}

describe('GET /api/health', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await build();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('returns 200 {status:"ok", db:"ok"} without a cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok' });
  });
});

describe('guarded /api scope', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await build();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 for a probe route inside the scope without a cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/probe' });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401, not 400, for an invalid body without a cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/probe-body', payload: { y: 1 } });
    expect(res.statusCode).toBe(401);
  });

  it('returns 200 for the probe route with a valid session cookie', async () => {
    const { hashPassword } = await import('./auth/password.js');
    await db.execute(sql`truncate session, app_user, household cascade`);
    process.env.OWNER_EMAIL = 'owner@example.test';
    process.env.OWNER_PASSWORD_HASH = await hashPassword('correct horse battery staple');
    const { seedOwner } = await import('./auth/seed.js');
    await seedOwner();

    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: 'owner@example.test', password: 'correct horse battery staple' },
    });
    expect(login.statusCode).toBe(200);
    const raw = login.headers['set-cookie'];
    const sid = (Array.isArray(raw) ? raw : [raw]).find(
      (c) => typeof c === 'string' && c.startsWith('sid='),
    ) as string;
    const res = await app.inject({
      method: 'GET',
      url: '/api/probe',
      headers: { cookie: sid.split(';')[0] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ probe: true });
  });

  it('keeps DELETE /api/session public', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/session' });
    expect(res.statusCode).toBe(204);
  });
});

describe('POST /api/session rate limit', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await build();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('returns 429 on the 11th request within a minute', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: 'nobody@example.test', password: 'wrong' },
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});

describe('rate limit with TRUST_PROXY unset', () => {
  it('keys on the socket IP, ignoring X-Forwarded-For', async () => {
    delete process.env.TRUST_PROXY;
    const app = await build();
    try {
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/session',
          headers: { 'x-forwarded-for': `203.0.113.${i + 1}` },
          payload: { email: 'nobody@example.test', password: 'wrong' },
        });
        codes.push(res.statusCode);
      }
      expect(codes[10]).toBe(429);
    } finally {
      await app.close();
    }
  });
});

describe('seedOwner hash validation', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate session, app_user, household cascade`);
    process.env.OWNER_EMAIL = 'owner@example.test';
  });

  it('rejects a plaintext password', async () => {
    process.env.OWNER_PASSWORD_HASH = 'hunter2-plaintext';
    const { seedOwner } = await import('./auth/seed.js');
    await expect(seedOwner()).rejects.toThrow(/argon2id/);
  });

  it('rejects a truncated hash', async () => {
    process.env.OWNER_PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ';
    const { seedOwner } = await import('./auth/seed.js');
    await expect(seedOwner()).rejects.toThrow(/argon2id/);
  });

  it('tells the user to quote the hash in .env', async () => {
    process.env.OWNER_PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ';
    const { seedOwner } = await import('./auth/seed.js');
    await expect(seedOwner()).rejects.toThrow(/quote/i);
  });

  it('rejects weak cost parameters', async () => {
    process.env.OWNER_PASSWORD_HASH = '$argon2id$v=19$m=8,t=1,p=1$c29tZXNhbHQ$aGFzaGhhc2hoYXNo';
    const { seedOwner } = await import('./auth/seed.js');
    await expect(seedOwner()).rejects.toThrow(/argon2id/);
  });
});
