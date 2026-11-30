import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery staple';
const MISSING = '00000000-0000-4000-8000-000000000000';

type Db = (typeof import('../db/client.js'))['db'];

let app: FastifyInstance;
let db: Db;
let cookie: string;

type Group = { id: string; name: string; categories: { id: string; name: string; kind: string }[] };

async function tree(): Promise<Group[]> {
  const res = await app.inject({ method: 'GET', url: '/api/categories', headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return res.json();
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
    sql`truncate category, category_group, account, institution, import_profile, session, app_user, household cascade`,
  );
  const { hashPassword } = await import('../auth/password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('../auth/seed.js');
  await seedOwner();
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

describe('categories', () => {
  it('seeds Sam\'s School as an expense category', async () => {
    const groups = await tree();
    const kids = groups.find((g) => g.name === 'Kids');
    expect(kids?.categories).toMatchObject([{ name: "Sam's School", kind: 'expense' }]);
    const income = groups.find((g) => g.name === 'Income');
    expect(income?.categories.map((c) => [c.name, c.kind]).sort()).toEqual([
      ['Family Income', 'income'],
      ['Paycheck', 'income'],
    ]);
    const fees = groups.find((g) => g.name === 'Fees & Interest');
    expect(fees?.categories).toMatchObject([{ name: 'Interest & Fees', kind: 'expense' }]);
  });

  it('does not reseed when groups already exist', async () => {
    const { seedCategories } = await import('./seed.js');
    const [h] = (await db.execute(sql`select id from household`)).rows as { id: string }[];
    await seedCategories(h.id);
    expect((await tree()).length).toBe(3);
  });

  it('returns 404 creating a subcategory under a missing group', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie },
      payload: { groupId: MISSING, name: 'Nope', kind: 'expense' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('creates a group and a category in it', async () => {
    const g = await app.inject({
      method: 'POST',
      url: '/api/categories/groups',
      headers: { cookie },
      payload: { name: 'Food' },
    });
    expect(g.statusCode).toBe(201);
    const c = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie },
      payload: { groupId: g.json().id, name: 'Groceries', kind: 'expense' },
    });
    expect(c.statusCode).toBe(201);
    expect(c.json()).toMatchObject({ name: 'Groceries', kind: 'expense', archived: false });
    const dup = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie },
      payload: { groupId: g.json().id, name: 'Groceries', kind: 'expense' },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('deletes an unused category with 204', async () => {
    // Seeded rules reference Sam's School; clear them so it is unused.
    await db.execute(sql`delete from payee_rule`);
    const groups = await tree();
    const cat = groups.find((g) => g.name === 'Kids')!.categories[0];
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/categories/${cat.id}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(204);
    expect((await tree()).find((g) => g.name === 'Kids')!.categories).toEqual([]);
  });

  it('renames and archives via PATCH but rejects kind changes with 400', async () => {
    const cat = (await tree()).find((g) => g.name === 'Kids')!.categories[0];
    const bad = await app.inject({
      method: 'PATCH',
      url: `/api/categories/${cat.id}`,
      headers: { cookie },
      payload: { kind: 'income' },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: 'PATCH',
      url: `/api/categories/${cat.id}`,
      headers: { cookie },
      payload: { name: 'School', archived: true },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ name: 'School', archived: true, kind: 'expense' });
  });

  it('requires authentication', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/categories' });
    expect(res.statusCode).toBe(401);
  });
});
