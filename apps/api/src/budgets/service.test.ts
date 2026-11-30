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
let householdId: string;
let accountId: string;
let school: string;
let otherCat: string;
let incomeCat: string;
let service: typeof import('./service.js');

let seq = 0;
async function insertTxn(opts: { postedOn: string; amount: string; categoryId?: string | null; isTransfer?: boolean }) {
  seq += 1;
  await db.execute(sql`
    insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw,
                               category_id, is_transfer, base_key, occurrence, dedupe_key)
    values (${householdId}, ${accountId}, ${opts.postedOn}, ${opts.amount}, 'PAYEE',
            ${opts.categoryId ?? null}, ${opts.isTransfer ?? false}, ${'bk' + seq}, 1, ${'dk' + seq})`);
}

async function catId(hh: string, name: string): Promise<string> {
  const r = await db.execute(sql`select id from category where household_id = ${hh} and name = ${name}`);
  return (r.rows[0] as { id: string }).id;
}

async function budgetCount(): Promise<number> {
  const r = await db.execute(sql`select count(*)::int as n from budget_month`);
  return (r.rows[0] as { n: number }).n;
}

const put = (month: string, categoryId: string, body: unknown) =>
  app.inject({ method: 'PUT', url: `/api/budgets/${month}/${categoryId}`, headers: { cookie }, payload: body as object });

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  service = await import('./service.js');
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();

  await db.execute(
    sql`truncate budget_month, transfer_suggestion, "transaction", import_row, bank_import, category, category_group, account, institution, import_profile, session, app_user, household cascade`,
  );
  const { hashPassword } = await import('../auth/password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('../auth/seed.js');
  await seedOwner();
  const hh = await db.execute(sql`select id from household limit 1`);
  householdId = (hh.rows[0] as { id: string }).id;
  const other = await db.execute(sql`insert into household (name) values ('Other') returning id`);
  const otherHouseholdId = (other.rows[0] as { id: string }).id;
  const { seedCategories } = await import('../categories/seed.js');
  await seedCategories(householdId);
  await seedCategories(otherHouseholdId);
  school = await catId(householdId, "Sam's School");
  incomeCat = await catId(householdId, 'Family Income');
  otherCat = await catId(otherHouseholdId, "Sam's School");

  const login = await app.inject({ method: 'POST', url: '/api/session', payload: { email: EMAIL, password: PASSWORD } });
  const raw = login.headers['set-cookie'];
  const sid = (Array.isArray(raw) ? raw : [raw]).find((c) => typeof c === 'string' && c.startsWith('sid=')) as string;
  cookie = sid.split(';')[0];

  await db.execute(sql`insert into import_profile (key, description, version) values ('p', 'p', 1) on conflict (key) do nothing`);
  const inst = await db.execute(sql`insert into institution (household_id, name) values (${householdId}, 'Bank') returning id`);
  const acct = await db.execute(sql`
    insert into account (household_id, institution_id, import_profile_id, name, type)
    values (${householdId}, ${(inst.rows[0] as { id: string }).id}, (select id from import_profile where key = 'p'), 'Mine', 'checking')
    returning id`);
  accountId = (acct.rows[0] as { id: string }).id;
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`delete from budget_month`);
  await db.execute(sql`delete from transfer_suggestion`);
  await db.execute(sql`delete from "transaction"`);
});

describe('suggestBudgets', () => {
  it('averages 300/200/100 over three months to 20000 cents', async () => {
    await insertTxn({ postedOn: '2026-09-10', amount: '-30000', categoryId: school });
    await insertTxn({ postedOn: '2026-10-10', amount: '-20000', categoryId: school });
    await insertTxn({ postedOn: '2026-11-10', amount: '-10000', categoryId: school });
    // outside the window: must not count
    await insertTxn({ postedOn: '2026-08-31', amount: '-99999', categoryId: school });
    const res = await service.suggestBudgets(householdId, 3, '2026-11');
    expect(res).toEqual([{ categoryId: school, suggestedCents: 20000n }]);
  });

  it('writes nothing to budget_month', async () => {
    await insertTxn({ postedOn: '2026-11-10', amount: '-10000', categoryId: school });
    const r = await app.inject({
      method: 'POST', url: '/api/budgets/suggest', headers: { cookie },
      payload: { lookbackMonths: 3, endMonth: '2026-11' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual([{ categoryId: school, suggestedCents: '3300' }]);
    expect(await budgetCount()).toBe(0);
  });

  it('excludes transfers and uncategorized rows', async () => {
    await insertTxn({ postedOn: '2026-11-10', amount: '-50000', categoryId: school, isTransfer: true });
    await insertTxn({ postedOn: '2026-11-11', amount: '-70000', categoryId: null });
    expect(await service.suggestBudgets(householdId, 1, '2026-11')).toEqual([]);
  });

  it('rounds half up: avg 149 -> 100, avg 49 dropped', async () => {
    await insertTxn({ postedOn: '2026-11-10', amount: '-149', categoryId: school });
    expect(await service.suggestBudgets(householdId, 1, '2026-11')).toEqual([{ categoryId: school, suggestedCents: 100n }]);
    await db.execute(sql`delete from "transaction"`);
    await insertTxn({ postedOn: '2026-11-10', amount: '-49', categoryId: school });
    expect(await service.suggestBudgets(householdId, 1, '2026-11')).toEqual([]);
  });

  it('December end month window excludes the following January', async () => {
    await insertTxn({ postedOn: '2026-12-31', amount: '-10000', categoryId: school });
    await insertTxn({ postedOn: '2027-01-01', amount: '-50000', categoryId: school });
    await insertTxn({ postedOn: '2026-11-30', amount: '-70000', categoryId: school });
    expect(await service.suggestBudgets(householdId, 1, '2026-12')).toEqual([{ categoryId: school, suggestedCents: 10000n }]);
  });

  it('January end month window spans the year boundary', async () => {
    await insertTxn({ postedOn: '2026-12-15', amount: '-10000', categoryId: school });
    await insertTxn({ postedOn: '2027-01-10', amount: '-30000', categoryId: school });
    await insertTxn({ postedOn: '2026-11-30', amount: '-90000', categoryId: school });
    await insertTxn({ postedOn: '2027-02-01', amount: '-90000', categoryId: school });
    expect(await service.suggestBudgets(householdId, 2, '2027-01')).toEqual([{ categoryId: school, suggestedCents: 20000n }]);
  });

  it('rejects year 0000 endMonth', async () => {
    const r = await app.inject({
      method: 'POST', url: '/api/budgets/suggest', headers: { cookie },
      payload: { lookbackMonths: 1, endMonth: '0000-01' },
    });
    expect(r.statusCode).toBe(400);
  });

  it('rejects lookback 0 and 13', async () => {
    for (const lookbackMonths of [0, 13]) {
      const r = await app.inject({
        method: 'POST', url: '/api/budgets/suggest', headers: { cookie },
        payload: { lookbackMonths, endMonth: '2026-11' },
      });
      expect(r.statusCode).toBe(400);
    }
  });
});

describe('budget storage', () => {
  it('PUT upserts on the unique key', async () => {
    const a = await put('2026-12', school, { budgetedCents: '10000' });
    expect(a.statusCode).toBe(200);
    const b = await put('2026-12', school, { budgetedCents: '25000' });
    expect(b.statusCode).toBe(200);
    expect(await budgetCount()).toBe(1);
    const g = await app.inject({ method: 'GET', url: '/api/budgets?month=2026-12', headers: { cookie } });
    expect(g.json()).toEqual([{ categoryId: school, budgetedCents: '25000' }]);
  });

  it("404s for another household's category", async () => {
    const r = await put('2026-12', otherCat, { budgetedCents: '100' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ error: 'category not found' });
    expect(await budgetCount()).toBe(0);
  });

  it('400s for negative or non-digit amounts', async () => {
    for (const budgetedCents of ['-100', '12.5', 'abc', '', '1'.repeat(20)]) {
      expect((await put('2026-12', school, { budgetedCents })).statusCode).toBe(400);
    }
    expect((await put('2026-12', school, { budgetedCents: 100 })).statusCode).toBe(400);
  });

  it('400s for an income category', async () => {
    const r = await put('2026-12', incomeCat, { budgetedCents: '100' });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'budgets apply to expense categories' });
    expect(await budgetCount()).toBe(0);
  });

  it('400s above the bigint max and for year 0000', async () => {
    expect((await put('2026-12', school, { budgetedCents: '9999999999999999999' })).statusCode).toBe(400);
    expect((await put('0000-01', school, { budgetedCents: '1' })).statusCode).toBe(400);
  });

  it('400s for malformed month and 404s for malformed categoryId', async () => {
    expect((await put('2026-13', school, { budgetedCents: '1' })).statusCode).toBe(400);
    expect((await put('nope', school, { budgetedCents: '1' })).statusCode).toBe(400);
    expect((await put('2026-12', 'not-a-uuid', { budgetedCents: '1' })).statusCode).toBe(404);
  });

  it('GET returns only the requested month', async () => {
    await put('2026-11', school, { budgetedCents: '111' });
    await put('2026-12', school, { budgetedCents: '222' });
    const g = await app.inject({ method: 'GET', url: '/api/budgets?month=2026-11', headers: { cookie } });
    expect(g.json()).toEqual([{ categoryId: school, budgetedCents: '111' }]);
    const bad = await app.inject({ method: 'GET', url: '/api/budgets?month=2026-1', headers: { cookie } });
    expect(bad.statusCode).toBe(400);
  });
});
