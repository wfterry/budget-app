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

const get = (qs = '') => app.inject({ method: 'GET', url: `/api/transactions${qs}`, headers: { cookie } });
const patch = (id: string, payload: unknown) =>
  app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, headers: { cookie }, payload: payload as object });

describe('GET /api/transactions', () => {
  it('requires a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/transactions' });
    expect(res.statusCode).toBe(401);
  });

  it('returns only the requested month, newest first', async () => {
    const a = await insertTxn({ postedOn: '2026-11-05' });
    const b = await insertTxn({ postedOn: '2026-11-28' });
    await insertTxn({ postedOn: '2026-10-31' });
    await insertTxn({ postedOn: '2026-12-01' });
    const res = await get('?month=2026-11');
    expect(res.statusCode).toBe(200);
    expect(res.json().map((t: { id: string }) => t.id)).toEqual([b, a]);
  });

  it('falls back to payeeRaw when payeeDisplay is null', async () => {
    await insertTxn({ postedOn: '2026-11-05', payeeRaw: 'AMZN MKTP', payeeDisplay: null });
    await insertTxn({ postedOn: '2026-11-04', payeeRaw: 'AMZN MKTP', payeeDisplay: 'Amazon' });
    const [first, second] = (await get()).json();
    expect(first).toMatchObject({ payee: 'AMZN MKTP', payeeRaw: 'AMZN MKTP', payeeDisplay: null });
    expect(second).toMatchObject({ payee: 'Amazon', payeeDisplay: 'Amazon' });
  });

  it('serializes amountCents as a decimal string and returns the full shape', async () => {
    await insertTxn({ postedOn: '2026-11-05', amount: '-9007199254740993' });
    const [t] = (await get()).json();
    expect(t.amountCents).toBe('-9007199254740993');
    expect(Object.keys(t).sort()).toEqual(
      [
        'id', 'accountId', 'postedOn', 'transactionDate', 'amountCents', 'payee', 'payeeRaw', 'payeeDisplay',
        'memoRaw', 'bankReference', 'categoryId', 'isTransfer', 'cleared', 'manuallyEdited', 'notes',
        'suggestedCategory',
      ].sort(),
    );
  });

  it('filters by account and category', async () => {
    const acct2 = await insertAccount(householdId, 'Second');
    await insertTxn({ postedOn: '2026-11-05' });
    const inAcct2 = await insertTxn({ acct: acct2, postedOn: '2026-11-05' });
    const cat = await insertTxn({ postedOn: '2026-11-06', categoryId: groceriesId });
    expect((await get(`?accountId=${acct2}`)).json().map((t: { id: string }) => t.id)).toEqual([inAcct2]);
    expect((await get(`?categoryId=${groceriesId}`)).json().map((t: { id: string }) => t.id)).toEqual([cat]);
  });

  it('searches payee_raw and payee_display case-insensitively', async () => {
    const raw = await insertTxn({ postedOn: '2026-11-05', payeeRaw: 'TRADER JOES #12' });
    const disp = await insertTxn({ postedOn: '2026-11-06', payeeRaw: 'XYZ', payeeDisplay: 'Corner Bakery' });
    await insertTxn({ postedOn: '2026-11-07', payeeRaw: 'OTHER' });
    expect((await get('?q=trader')).json().map((t: { id: string }) => t.id)).toEqual([raw]);
    expect((await get('?q=BAKERY')).json().map((t: { id: string }) => t.id)).toEqual([disp]);
  });

  it('treats % and _ in q literally', async () => {
    await insertTxn({ postedOn: '2026-11-05', payeeRaw: 'ABC' });
    expect((await get('?q=%25')).json()).toEqual([]);
  });

  it('applies limit and rejects limit above 500', async () => {
    await insertTxn({ postedOn: '2026-11-05' });
    await insertTxn({ postedOn: '2026-11-06' });
    expect((await get('?limit=1')).json()).toHaveLength(1);
    expect((await get('?limit=501')).statusCode).toBe(400);
    expect((await get('?limit=0')).statusCode).toBe(400);
  });

  it('pages with offset and reports the filtered total in X-Total-Count', async () => {
    const ids: string[] = [];
    for (const d of ['01', '02', '03', '04', '05']) ids.push(await insertTxn({ postedOn: `2026-11-${d}` }));
    await insertTxn({ postedOn: '2026-10-15' });
    const newestFirst = [...ids].reverse();
    const page1 = await get('?month=2026-11&limit=2&offset=0');
    expect(page1.headers['x-total-count']).toBe('5');
    expect(page1.json().map((t: { id: string }) => t.id)).toEqual(newestFirst.slice(0, 2));
    const page3 = await get('?month=2026-11&limit=2&offset=4');
    expect(page3.json().map((t: { id: string }) => t.id)).toEqual(newestFirst.slice(4));
    const past = await get('?month=2026-11&limit=2&offset=10');
    expect(past.json()).toEqual([]);
    expect(past.headers['x-total-count']).toBe('5');
    expect((await get('?offset=-1')).statusCode).toBe(400);
    expect((await get('?offset=1.5')).statusCode).toBe(400);
  });

  it('rejects malformed uuid and month with 400', async () => {
    expect((await get('?accountId=nope')).statusCode).toBe(400);
    expect((await get('?categoryId=nope')).statusCode).toBe(400);
    expect((await get('?month=2026-13')).statusCode).toBe(400);
    expect((await get('?month=2026-1')).statusCode).toBe(400);
  });

  it("never returns another household's transactions", async () => {
    await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-05' });
    expect((await get()).json()).toEqual([]);
    expect((await get(`?accountId=${otherAccountId}`)).json()).toEqual([]);
  });
});

describe('PATCH /api/transactions/:id', () => {
  it('sets manuallyEdited and applies fields', async () => {
    const id = await insertTxn({ postedOn: '2026-11-05' });
    const res = await patch(id, {
      categoryId: groceriesId,
      payeeDisplay: 'Nice Name',
      notes: 'weekly shop',
      cleared: true,
      isTransfer: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id,
      categoryId: groceriesId,
      payee: 'Nice Name',
      payeeDisplay: 'Nice Name',
      notes: 'weekly shop',
      cleared: true,
      isTransfer: true,
      manuallyEdited: true,
      amountCents: '-290',
    });
  });

  it('sets manuallyEdited even for a single-field patch and null uncategorizes', async () => {
    const id = await insertTxn({ postedOn: '2026-11-05', categoryId: groceriesId });
    const res = await patch(id, { categoryId: null });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ categoryId: null, manuallyEdited: true });
  });

  it('rejects unknown and immutable fields with 400', async () => {
    const id = await insertTxn({ postedOn: '2026-11-05' });
    expect((await patch(id, { amountCents: '5' })).statusCode).toBe(400);
    expect((await patch(id, { categoryId: 'nope' })).statusCode).toBe(400);
  });

  it('404s for a category in another household', async () => {
    const id = await insertTxn({ postedOn: '2026-11-05' });
    const res = await patch(id, { categoryId: otherCategoryId });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'category not found' });
    const [t] = (await get()).json();
    expect(t.manuallyEdited).toBe(false);
  });

  it('404s for unknown, malformed, and other-household ids', async () => {
    const theirs = await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-05' });
    for (const id of [MISSING, 'not-a-uuid', theirs]) {
      const res = await patch(id, { cleared: true });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not found' });
    }
    const rows = await db.execute(sql`select cleared from "transaction" where id = ${theirs}`);
    expect((rows.rows[0] as { cleared: boolean }).cleared).toBe(false);
  });

  it('409s isTransfer=false on a paired transfer and writes nothing; other edits still work', async () => {
    const second = await insertAccount(householdId, 'Checking-F2');
    const out = await insertTxn({ postedOn: '2026-11-05', amount: '-10000' });
    const inn = await insertTxn({ acct: second, postedOn: '2026-11-05', amount: '10000' });
    await db.execute(sql`update "transaction" set transfer_pair_id = ${inn}, is_transfer = true where id = ${out}`);
    await db.execute(sql`update "transaction" set transfer_pair_id = ${out}, is_transfer = true where id = ${inn}`);

    const res = await patch(out, { isTransfer: false, notes: 'should not land' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'transfer is paired; unpair it first' });
    const row = (
      await db.execute(sql`select is_transfer, transfer_pair_id, notes, manually_edited from "transaction" where id = ${out}`)
    ).rows[0];
    expect(row).toEqual({ is_transfer: true, transfer_pair_id: inn, notes: null, manually_edited: false });

    const ok = await patch(out, { notes: 'card payment', isTransfer: true });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ notes: 'card payment', isTransfer: true });
  });
});

describe('category in use', () => {
  it('refuses to delete a category with transactions (409) but deletes an unused one (204)', async () => {
    await insertTxn({ postedOn: '2026-11-05', categoryId: groceriesId });
    const used = await app.inject({ method: 'DELETE', url: `/api/categories/${groceriesId}`, headers: { cookie } });
    expect(used.statusCode).toBe(409);
    expect(used.json()).toEqual({ error: 'category has transactions; archive it instead' });

    const free = await insertCategory(householdId, 'Unused');
    const ok = await app.inject({ method: 'DELETE', url: `/api/categories/${free}`, headers: { cookie } });
    expect(ok.statusCode).toBe(204);
  });

  it('refuses to delete a category with a budget (409) but deletes an unused one (204)', async () => {
    const budgeted = await insertCategory(householdId, 'Budgeted');
    await db.execute(sql`
      insert into budget_month (household_id, month, category_id, budgeted_cents)
      values (${householdId}, '2026-11-01', ${budgeted}, 50000)`);
    const blocked = await app.inject({ method: 'DELETE', url: `/api/categories/${budgeted}`, headers: { cookie } });
    expect(blocked.statusCode).toBe(409);
    const still = await db.execute(sql`select id from category where id = ${budgeted}`);
    expect(still.rows).toHaveLength(1);

    const free = await insertCategory(householdId, 'Unbudgeted');
    const ok = await app.inject({ method: 'DELETE', url: `/api/categories/${free}`, headers: { cookie } });
    expect(ok.statusCode).toBe(204);
  });
});

describe('category.kind check constraint', () => {
  it('rejects an invalid kind via raw SQL', async () => {
    const g = await db.execute(
      sql`select group_id from category where id = ${groceriesId}`,
    );
    const groupId = (g.rows[0] as { group_id: string }).group_id;
    await expect(
      db.execute(sql`insert into category (household_id, group_id, name, kind)
                     values (${householdId}, ${groupId}, 'Bad', 'bogus')`),
    ).rejects.toThrow();
  });
});
