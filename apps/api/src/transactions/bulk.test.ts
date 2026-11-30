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
let householdId: string;
let accountId: string;
let otherHouseholdId: string;
let otherAccountId: string;
let groceriesId: string;
let otherCategoryId: string;

let seq = 0;
async function insertTxn(opts: {
  acct?: string;
  hh?: string;
  postedOn: string;
  amount?: string;
  payeeRaw?: string;
  payeeDisplay?: string | null;
  categoryId?: string | null;
}): Promise<string> {
  seq += 1;
  const res = await db.execute(sql`
    insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw, payee_display,
                               category_id, base_key, occurrence, dedupe_key)
    values (${opts.hh ?? householdId}, ${opts.acct ?? accountId}, ${opts.postedOn}, ${opts.amount ?? '-290'},
            ${opts.payeeRaw ?? 'RAW PAYEE'}, ${opts.payeeDisplay ?? null}, ${opts.categoryId ?? null},
            ${'bk' + seq}, 1, ${'dk' + seq})
    returning id`);
  return (res.rows[0] as { id: string }).id;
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
    values (${hh}, ${(inst.rows[0] as { id: string }).id}, (select id from import_profile where key = 'p'), ${name}, 'credit_card')
    returning id`);
  return (acct.rows[0] as { id: string }).id;
}

async function insertCategory(hh: string, name: string): Promise<string> {
  const g = await db.execute(
    sql`insert into category_group (household_id, name) values (${hh}, ${'G ' + name}) returning id`,
  );
  const c = await db.execute(sql`
    insert into category (household_id, group_id, name, kind)
    values (${hh}, ${(g.rows[0] as { id: string }).id}, ${name}, 'expense') returning id`);
  return (c.rows[0] as { id: string }).id;
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();

  await db.execute(
    sql`truncate "transaction", import_row, bank_import, category, category_group, account, institution, import_profile, session, app_user, household cascade`,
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
  groceriesId = await insertCategory(householdId, 'Groceries');
  otherCategoryId = await insertCategory(otherHouseholdId, 'Secret');
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`delete from "transaction"`);
});

const bulk = (payload: unknown) =>
  app.inject({ method: 'POST', url: '/api/transactions/bulk-categorize', headers: { cookie }, payload: payload as object });

async function state(id: string) {
  const r = await db.execute(sql`select category_id, manually_edited from "transaction" where id = ${id}`);
  const row = r.rows[0] as { category_id: string | null; manually_edited: boolean };
  return { categoryId: row.category_id, manuallyEdited: row.manually_edited };
}

describe('POST /api/transactions/bulk-categorize', () => {
  it('requires a session', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/transactions/bulk-categorize',
      payload: { transactionIds: [MISSING], categoryId: groceriesId },
    });
    expect(res.statusCode).toBe(401);
  });

  it('updates the selected rows and leaves others alone', async () => {
    const ids = [
      await insertTxn({ postedOn: '2026-11-01' }),
      await insertTxn({ postedOn: '2026-11-02' }),
      await insertTxn({ postedOn: '2026-11-03' }),
    ];
    const untouched = await insertTxn({ postedOn: '2026-11-04' });
    const res = await bulk({ transactionIds: ids, categoryId: groceriesId });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ updated: 3 });
    for (const id of ids) expect(await state(id)).toEqual({ categoryId: groceriesId, manuallyEdited: true });
    expect(await state(untouched)).toEqual({ categoryId: null, manuallyEdited: false });
  });

  it('uncategorizes with categoryId null', async () => {
    const id = await insertTxn({ postedOn: '2026-11-01', categoryId: groceriesId });
    const res = await bulk({ transactionIds: [id], categoryId: null });
    expect(res.json()).toEqual({ updated: 1 });
    expect(await state(id)).toEqual({ categoryId: null, manuallyEdited: true });
  });

  it('de-duplicates ids', async () => {
    const id = await insertTxn({ postedOn: '2026-11-01' });
    const res = await bulk({ transactionIds: [id, id, id], categoryId: groceriesId });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ updated: 1 });
  });

  it('404s and changes nothing when any id is another household\'s', async () => {
    const mine = await insertTxn({ postedOn: '2026-11-01' });
    const theirs = await insertTxn({ postedOn: '2026-11-02', acct: otherAccountId, hh: otherHouseholdId });
    const res = await bulk({ transactionIds: [mine, theirs], categoryId: groceriesId });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not found' });
    expect(await state(mine)).toEqual({ categoryId: null, manuallyEdited: false });
    expect(await state(theirs)).toEqual({ categoryId: null, manuallyEdited: false });
  });

  it('404s when an id does not exist', async () => {
    const mine = await insertTxn({ postedOn: '2026-11-01' });
    const res = await bulk({ transactionIds: [mine, MISSING], categoryId: groceriesId });
    expect(res.statusCode).toBe(404);
    expect(await state(mine)).toEqual({ categoryId: null, manuallyEdited: false });
  });

  it('404s for a foreign category and changes nothing', async () => {
    const mine = await insertTxn({ postedOn: '2026-11-01' });
    const res = await bulk({ transactionIds: [mine], categoryId: otherCategoryId });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'category not found' });
    expect(await state(mine)).toEqual({ categoryId: null, manuallyEdited: false });
  });

  it('rejects invalid bodies with 400', async () => {
    const id = await insertTxn({ postedOn: '2026-11-01' });
    expect((await bulk({ transactionIds: [], categoryId: groceriesId })).statusCode).toBe(400);
    expect((await bulk({ transactionIds: ['nope'], categoryId: groceriesId })).statusCode).toBe(400);
    expect((await bulk({ transactionIds: [id], categoryId: 'nope' })).statusCode).toBe(400);
    expect((await bulk({ transactionIds: [id] })).statusCode).toBe(400);
    expect((await bulk({ transactionIds: [id], categoryId: null, extra: 1 })).statusCode).toBe(400);
    const tooMany = Array.from({ length: 501 }, () => MISSING);
    expect((await bulk({ transactionIds: tooMany, categoryId: null })).statusCode).toBe(400);
  });
});
