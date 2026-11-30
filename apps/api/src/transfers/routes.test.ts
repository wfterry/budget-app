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
let secondAccountId: string;

let seq = 0;
async function insertTxn(opts: {
  acct?: string;
  hh?: string;
  postedOn: string;
  amount?: string;
  payeeRaw?: string;
  payeeDisplay?: string | null;
  categoryId?: string | null;
  isTransfer?: boolean;
}): Promise<string> {
  seq += 1;
  const res = await db.execute(sql`
    insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw, payee_display,
                               category_id, is_transfer, base_key, occurrence, dedupe_key)
    values (${opts.hh ?? householdId}, ${opts.acct ?? accountId}, ${opts.postedOn}, ${opts.amount ?? '-290'},
            ${opts.payeeRaw ?? 'RAW PAYEE'}, ${opts.payeeDisplay ?? null}, ${opts.categoryId ?? null}, ${opts.isTransfer ?? false},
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
  secondAccountId = await insertAccount(householdId, 'Savings');
  otherAccountId = await insertAccount(otherHouseholdId, 'Theirs');
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`delete from transfer_suggestion`);
  await db.execute(sql`delete from "transaction"`);
});

const getSug = () => app.inject({ method: 'GET', url: '/api/transfers/suggestions', headers: { cookie } });
const post = (id: string, action: 'confirm' | 'reject') =>
  app.inject({ method: 'POST', url: `/api/transfers/${id}/${action}`, headers: { cookie } });

async function seedPair() {
  const out = await insertTxn({ postedOn: '2026-11-03', amount: '-50000', payeeRaw: 'Transfer to Savings', isTransfer: true });
  const inn = await insertTxn({ acct: secondAccountId, postedOn: '2026-11-04', amount: '50000', payeeRaw: 'Deposit', isTransfer: true });
  return { out, inn };
}
const pairOf = async (id: string) =>
  ((await db.execute(sql`select transfer_pair_id as p, is_transfer as t from "transaction" where id = ${id}`)).rows[0] as { p: string | null; t: boolean });

describe('transfers', () => {
  it('requires a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/transfers/suggestions' });
    expect(res.statusCode).toBe(401);
  });

  it('suggests a pair with decimal-string amounts', async () => {
    const { out, inn } = await seedPair();
    const res = await getSug();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.suggestions).toHaveLength(1);
    expect(body.suggestions[0]).toMatchObject({
      outTxnId: out, inTxnId: inn, daysApart: 1, outAmountCents: '-50000', inAmountCents: '50000',
      outPayee: 'Transfer to Savings', inPayee: 'Deposit', outPostedOn: '2026-11-03', inPostedOn: '2026-11-04',
    });
  });

  it('confirm pairs both rows and marks confirmed', async () => {
    const { out, inn } = await seedPair();
    const id = (await getSug()).json().suggestions[0].id;
    const res = await post(id, 'confirm');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await pairOf(out)).toEqual({ p: inn, t: true });
    expect(await pairOf(inn)).toEqual({ p: out, t: true });
    const st = await db.execute(sql`select status from transfer_suggestion where id = ${id}`);
    expect((st.rows[0] as { status: string }).status).toBe('confirmed');
    expect((await post(id, 'confirm')).statusCode).toBe(409);
    expect((await getSug()).json().suggestions).toHaveLength(0);
  });

  it('confirm refuses when a transaction was already paired', async () => {
    const { out, inn } = await seedPair();
    const id = (await getSug()).json().suggestions[0].id;
    await db.execute(sql`update "transaction" set transfer_pair_id = ${inn} where id = ${out}`);
    const res = await post(id, 'confirm');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'already paired' });
  });

  it('hides a stale suggestion once one of its transactions is paired elsewhere', async () => {
    const x = await insertTxn({ postedOn: '2026-11-03', amount: '-9000', payeeRaw: 'Out', isTransfer: true });
    await insertTxn({ acct: secondAccountId, postedOn: '2026-11-04', amount: '9000', payeeRaw: 'In Y', isTransfer: true });
    await insertTxn({ acct: secondAccountId, postedOn: '2026-11-05', amount: '9000', payeeRaw: 'In Z', isTransfer: true });
    const first = (await getSug()).json();
    expect(first.suggestions).toHaveLength(1);
    const z = (await db.execute(sql`select id from "transaction" where payee_raw = 'In Z'`)).rows[0] as { id: string };
    const y = (await db.execute(sql`select id from "transaction" where payee_raw = 'In Y'`)).rows[0] as { id: string };
    await db.execute(sql`insert into transfer_suggestion (household_id, out_txn_id, in_txn_id, days_apart) values (${householdId}, ${x}, ${z.id}, 2) on conflict do nothing`);
    const rows = (await db.execute(sql`select id, in_txn_id from transfer_suggestion where out_txn_id = ${x}`)).rows as { id: string; in_txn_id: string }[];
    expect(rows).toHaveLength(2);
    const b = rows.find((r) => r.in_txn_id === z.id)!;
    expect((await post(b.id, 'confirm')).statusCode).toBe(200);
    const after = (await getSug()).json();
    expect(after.suggestions).toHaveLength(0);
    const a = rows.find((r) => r.in_txn_id === y.id)!;
    const st = await db.execute(sql`select status from transfer_suggestion where id = ${a.id}`);
    expect((st.rows[0] as { status: string }).status).toBe('suggested');
  });

  it('reject leaves transactions untouched and marks rejected', async () => {
    const { out, inn } = await seedPair();
    const id = (await getSug()).json().suggestions[0].id;
    const res = await post(id, 'reject');
    expect(res.statusCode).toBe(200);
    expect((await pairOf(out)).p).toBeNull();
    expect((await pairOf(inn)).p).toBeNull();
    const st = await db.execute(sql`select status from transfer_suggestion where id = ${id}`);
    expect((st.rows[0] as { status: string }).status).toBe('rejected');
    const again = await post(id, 'reject');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'already decided' });
  });

  it('does not re-suggest a rejected pair', async () => {
    await seedPair();
    const id = (await getSug()).json().suggestions[0].id;
    await post(id, 'reject');
    expect((await getSug()).json().suggestions).toHaveLength(0);
  });

  it('lists an unpaired Deposit from Vacation as unmatched', async () => {
    const dep = await insertTxn({ postedOn: '2026-11-05', amount: '12345', payeeRaw: 'Deposit from Vacation', isTransfer: true });
    const body = (await getSug()).json();
    expect(body.suggestions).toHaveLength(0);
    expect(body.unmatched).toEqual([
      { id: dep, accountId, postedOn: '2026-11-05', payee: 'Deposit from Vacation', amountCents: '12345' },
    ]);
  });

  it('does not use ordinary purchases as candidates', async () => {
    await insertTxn({ postedOn: '2026-11-03', amount: '-5000', payeeRaw: 'Out', isTransfer: true });
    await insertTxn({ acct: secondAccountId, postedOn: '2026-11-03', amount: '5000', payeeRaw: 'Refund from store' });
    expect((await getSug()).json().suggestions).toHaveLength(0);
  });

  it('returns 404 for unknown, malformed, and other-household ids', async () => {
    const o = await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-03', amount: '-700', isTransfer: true });
    const i = await insertTxn({ hh: otherHouseholdId, acct: otherAccountId, postedOn: '2026-11-03', amount: '700', isTransfer: true });
    const r = await db.execute(sql`insert into transfer_suggestion (household_id, out_txn_id, in_txn_id, days_apart)
      values (${otherHouseholdId}, ${o}, ${i}, 0) returning id`);
    const otherId = (r.rows[0] as { id: string }).id;
    for (const id of [otherId, MISSING, 'not-a-uuid']) {
      const res = await post(id, 'confirm');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'not found' });
      expect((await post(id, 'reject')).statusCode).toBe(404);
    }
  });
});
