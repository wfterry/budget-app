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
let otherHouseholdId: string;
let otherAccountId: string;
let school: string;
let familyIncome: string;
let otherCat: string;
let queries: typeof import('./queries.js');

let seq = 0;
async function insertTxn(opts: {
  acct?: string;
  hh?: string;
  postedOn: string;
  amount: string;
  categoryId?: string | null;
  isTransfer?: boolean;
}) {
  seq += 1;
  await db.execute(sql`
    insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw,
                               category_id, is_transfer, base_key, occurrence, dedupe_key)
    values (${opts.hh ?? householdId}, ${opts.acct ?? accountId}, ${opts.postedOn}, ${opts.amount}, 'PAYEE',
            ${opts.categoryId ?? null}, ${opts.isTransfer ?? false}, ${'bk' + seq}, 1, ${'dk' + seq})`);
}

async function insertAccount(hh: string, name: string): Promise<string> {
  await db.execute(
    sql`insert into import_profile (key, description, version) values ('p', 'p', 1) on conflict (key) do nothing`,
  );
  const inst = await db.execute(
    sql`insert into institution (household_id, name) values (${hh}, ${'Bank ' + name}) returning id`,
  );
  const acct = await db.execute(sql`
    insert into account (household_id, institution_id, import_profile_id, name, type)
    values (${hh}, ${(inst.rows[0] as { id: string }).id}, (select id from import_profile where key = 'p'), ${name}, 'checking')
    returning id`);
  return (acct.rows[0] as { id: string }).id;
}

async function catId(hh: string, name: string): Promise<string> {
  const r = await db.execute(sql`select id from category where household_id = ${hh} and name = ${name}`);
  return (r.rows[0] as { id: string }).id;
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  queries = await import('./queries.js');
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();

  await db.execute(
    sql`truncate transfer_suggestion, "transaction", import_row, bank_import, category, category_group, account, institution, import_profile, session, app_user, household cascade`,
  );
  const { hashPassword } = await import('../auth/password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('../auth/seed.js');
  await seedOwner();
  const hh = await db.execute(sql`select id from household limit 1`);
  householdId = (hh.rows[0] as { id: string }).id;
  const other = await db.execute(sql`insert into household (name) values ('Other') returning id`);
  otherHouseholdId = (other.rows[0] as { id: string }).id;
  const { seedCategories } = await import('../categories/seed.js');
  await seedCategories(householdId);
  await seedCategories(otherHouseholdId);
  school = await catId(householdId, "Sam's School");
  familyIncome = await catId(householdId, 'Family Income');
  otherCat = await catId(otherHouseholdId, 'Family Income');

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

  accountId = await insertAccount(householdId, 'Mine');
  otherAccountId = await insertAccount(otherHouseholdId, 'Theirs');
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`delete from transfer_suggestion`);
  await db.execute(sql`delete from "transaction"`);
});

describe('monthlySummary', () => {
  it('excludes transfer rows from income and spending', async () => {
    await insertTxn({ postedOn: '2026-11-03', amount: '-50000', categoryId: school, isTransfer: true });
    await insertTxn({ postedOn: '2026-11-03', amount: '50000', categoryId: familyIncome, isTransfer: true });
    await insertTxn({ postedOn: '2026-11-03', amount: '-777', isTransfer: true });
    const s = await queries.monthlySummary(householdId, '2026-11');
    expect(s.incomeCents).toBe(0n);
    expect(s.spendingCents).toBe(0n);
    expect(s.netCents).toBe(0n);
    expect(s.bySubcategory).toEqual([]);
  });

  it('nets a reimbursement against the expense subcategory, not income', async () => {
    await insertTxn({ postedOn: '2026-11-05', amount: '-50000', categoryId: school });
    await insertTxn({ postedOn: '2026-11-20', amount: '50000', categoryId: school });
    const s = await queries.monthlySummary(householdId, '2026-11');
    expect(s.incomeCents).toBe(0n);
    expect(s.spendingCents).toBe(0n);
    expect(s.bySubcategory).toEqual([
      { categoryId: school, group: 'Kids', name: "Sam's School", kind: 'expense', netCents: 0n },
    ]);
  });

  it('counts a Family Income deposit as income', async () => {
    await insertTxn({ postedOn: '2026-11-05', amount: '10500', categoryId: familyIncome });
    const s = await queries.monthlySummary(householdId, '2026-11');
    expect(s.incomeCents).toBe(10500n);
    expect(s.spendingCents).toBe(0n);
    expect(s.netCents).toBe(10500n);
    expect(s.bySubcategory).toEqual([
      { categoryId: familyIncome, group: 'Income', name: 'Family Income', kind: 'income', netCents: 10500n },
    ]);
  });

  it('includes uncategorized rows in spending', async () => {
    await insertTxn({ postedOn: '2026-11-05', amount: '-2000' });
    await insertTxn({ postedOn: '2026-11-06', amount: '-1000', categoryId: school });
    const s = await queries.monthlySummary(householdId, '2026-11');
    expect(s.spendingCents).toBe(3000n);
    expect(s.netCents).toBe(-3000n);
    expect(s.bySubcategory).toContainEqual({
      categoryId: 'uncategorized', group: 'Uncategorized', name: 'Uncategorized', kind: 'expense', netCents: 2000n,
    });
  });

  it('respects month boundaries', async () => {
    await insertTxn({ postedOn: '2026-10-31', amount: '-100' });
    await insertTxn({ postedOn: '2026-11-01', amount: '-200' });
    await insertTxn({ postedOn: '2026-11-30', amount: '-400' });
    await insertTxn({ postedOn: '2026-12-01', amount: '-800' });
    expect((await queries.monthlySummary(householdId, '2026-11')).spendingCents).toBe(600n);
    await insertTxn({ postedOn: '2027-01-31', amount: '-5' });
    expect((await queries.monthlySummary(householdId, '2026-12')).spendingCents).toBe(800n);
  });

  it("excludes another household's rows", async () => {
    await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-05', amount: '99900', categoryId: otherCat });
    await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-05', amount: '-4000' });
    const s = await queries.monthlySummary(householdId, '2026-11');
    expect(s.incomeCents).toBe(0n);
    expect(s.spendingCents).toBe(0n);
    expect(s.bySubcategory).toEqual([]);
  });
});

describe('yearlySummary', () => {
  it('returns 12 zero-filled months', async () => {
    const y = await queries.yearlySummary(householdId, 2026);
    expect(y).toHaveLength(12);
    expect(y.map((m) => m.month)).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
    );
    for (const m of y) {
      expect(m.incomeCents).toBe(0n);
      expect(m.spendingCents).toBe(0n);
      expect(m.netCents).toBe(0n);
      expect(m.bySubcategory).toEqual([]);
    }
  });

  it('places rows in their month', async () => {
    await insertTxn({ postedOn: '2026-03-10', amount: '-1500' });
    await insertTxn({ postedOn: '2026-03-11', amount: '2500', categoryId: familyIncome });
    const y = await queries.yearlySummary(householdId, 2026);
    expect(y[2]!.spendingCents).toBe(1500n);
    expect(y[2]!.incomeCents).toBe(2500n);
    expect(y[1]!.spendingCents).toBe(0n);
  });
});

describe('report routes', () => {
  const get = (url: string, withCookie = true) =>
    app.inject({ method: 'GET', url, headers: withCookie ? { cookie } : {} });

  it('requires a session', async () => {
    expect((await get('/api/reports/monthly?month=2026-11', false)).statusCode).toBe(401);
  });

  it('returns 400 for malformed month or year', async () => {
    expect((await get('/api/reports/monthly?month=2026-13')).statusCode).toBe(400);
    expect((await get('/api/reports/monthly')).statusCode).toBe(400);
    expect((await get('/api/reports/yearly?year=26')).statusCode).toBe(400);
    expect((await get('/api/reports/yearly?year=abcd')).statusCode).toBe(400);
  });

  it('returns 400 (not 500) for year 0000', async () => {
    expect((await get('/api/reports/monthly?month=0000-01')).statusCode).toBe(400);
    expect((await get('/api/reports/yearly?year=0000')).statusCode).toBe(400);
  });

  it('serializes bigints as decimal strings', async () => {
    await insertTxn({ postedOn: '2026-11-05', amount: '10500', categoryId: familyIncome });
    await insertTxn({ postedOn: '2026-11-06', amount: '-2000' });
    const res = await get('/api/reports/monthly?month=2026-11');
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.month).toBe('2026-11');
    expect(b.incomeCents).toBe('10500');
    expect(b.spendingCents).toBe('2000');
    expect(b.netCents).toBe('8500');
    expect(b.bySubcategory.every((r: { netCents: unknown }) => typeof r.netCents === 'string')).toBe(true);
    const y = await get('/api/reports/yearly?year=2026');
    expect(y.statusCode).toBe(200);
    expect(y.json()).toHaveLength(12);
    expect(y.json()[10].incomeCents).toBe('10500');
  });
});
