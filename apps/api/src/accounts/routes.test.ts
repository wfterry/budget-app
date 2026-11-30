import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery staple';

type Db = (typeof import('../db/client.js'))['db'];

let app: FastifyInstance;
let db: Db;
let cookie: string;

const validBody = {
  name: 'Chase Freedom',
  institutionName: 'Chase',
  type: 'credit_card',
  last4: '1234',
  importProfileKey: 'chase_card',
  isBudgetAccount: true,
};

function post(body: unknown) {
  return app.inject({ method: 'POST', url: '/api/accounts', headers: { cookie }, payload: body as object });
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(
    sql`truncate account, institution, import_profile, session, app_user, household cascade`,
  );
  const { hashPassword } = await import('../auth/password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('../auth/seed.js');
  await seedOwner();
  await db.execute(
    sql`insert into import_profile (key, description, version) values ('chase_card', 'Chase card CSV', 1)`,
  );
  const login = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: EMAIL, password: PASSWORD },
  });
  const raw = login.headers['set-cookie'];
  const sid = (Array.isArray(raw) ? raw : [raw]).find(
    (c) => typeof c === 'string' && c.startsWith('sid='),
  ) as string;
  cookie = sid.split(';')[0];
});

describe('accounts', () => {
  it('creates a credit_card account for Chase and returns 201', async () => {
    const res = await post(validBody);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({
      name: 'Chase Freedom',
      type: 'credit_card',
      last4: '1234',
      isBudgetAccount: true,
      archived: false,
    });
    expect(body.id).toBeTruthy();
  });

  it('returns 400 for an unknown account type', async () => {
    const res = await post({ ...validBody, type: 'piggybank' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for an unknown import profile key', async () => {
    const res = await post({ ...validBody, importProfileKey: 'nope' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'unknown import profile' });
  });

  it('reuses the institution row when the name matches', async () => {
    expect((await post(validBody)).statusCode).toBe(201);
    expect((await post({ ...validBody, name: 'Chase Sapphire', last4: '5678' })).statusCode).toBe(201);
    const inst = await db.execute(sql`select id from institution`);
    expect(inst.rows).toHaveLength(1);
    const accts = await db.execute(sql`select distinct institution_id from account`);
    expect(accts.rows).toHaveLength(1);
  });

  it('lists accounts and patches name and archived', async () => {
    const created = (await post(validBody)).json();
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/accounts/${created.id}`,
      headers: { cookie },
      payload: { name: 'Renamed', archived: true },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({ name: 'Renamed', archived: true });
    const list = await app.inject({ method: 'GET', url: '/api/accounts', headers: { cookie } });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0]).toMatchObject({ name: 'Renamed', archived: true });
  });

  it('returns 404 with a body for PATCH on a missing UUID', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/accounts/00000000-0000-4000-8000-000000000000',
      headers: { cookie },
      payload: { name: 'x' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not found' });
  });

  it('returns 404 (not 500) for PATCH on a non-UUID id', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/accounts/not-a-uuid',
      headers: { cookie },
      payload: { name: 'x' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 for PATCH with an invalid body', async () => {
    const created = (await post(validBody)).json();
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/accounts/${created.id}`,
      headers: { cookie },
      payload: { type: 'bogus', name: '' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('isolates accounts between households', async () => {
    const created = (await post(validBody)).json();

    const { hashPassword } = await import('../auth/password.js');
    const hash = await hashPassword('other password');
    const hh = await db.execute(sql`insert into household (name) values ('Other') returning id`);
    const householdId = (hh.rows[0] as { id: string }).id;
    const u = await db.execute(
      sql`insert into app_user (household_id, email, password_hash, role)
          values (${householdId}, 'other@example.test', ${hash}, 'owner') returning id`,
    );
    const userId = (u.rows[0] as { id: string }).id;
    const token = 'other-household-token';
    const { createHash } = await import('node:crypto');
    const sid = createHash('sha256').update(token).digest('hex');
    await db.execute(
      sql`insert into session (id, user_id, expires_at) values (${sid}, ${userId}, now() + interval '1 day')`,
    );
    const other = `sid=${token}`;

    const list = await app.inject({ method: 'GET', url: '/api/accounts', headers: { cookie: other } });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([]);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/accounts/${created.id}`,
      headers: { cookie: other },
      payload: { name: 'hijack' },
    });
    expect(patch.statusCode).toBe(404);
  });

  it('returns 401 for unauthenticated GET /api/accounts', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/accounts' });
    expect(res.statusCode).toBe(401);
  });
});
