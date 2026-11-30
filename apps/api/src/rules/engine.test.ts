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
type Engine = typeof import('./engine.js');
type PayeeRule = Parameters<Engine['ruleMatches']>[0];

let app: FastifyInstance;
let db: Db;
let engine: Engine;
let cookie: string;
let householdId: string;
let accountId: string;
let otherHouseholdId: string;
let catA: string;
let catB: string;
let otherCat: string;

let seq = 0;
async function insertTxn(opts: {
  payeeRaw: string;
  amount?: string;
  manual?: boolean;
  payeeDisplay?: string | null;
  categoryId?: string | null;
}): Promise<string> {
  seq += 1;
  const res = await db.execute(sql`
    insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw, payee_display,
                               category_id, manually_edited, base_key, occurrence, dedupe_key)
    values (${householdId}, ${accountId}, '2026-11-05', ${opts.amount ?? '-500'}, ${opts.payeeRaw},
            ${opts.payeeDisplay ?? null}, ${opts.categoryId ?? null}, ${opts.manual ?? false},
            ${'bk' + seq}, 1, ${'dk' + seq})
    returning id`);
  return (res.rows[0] as { id: string }).id;
}

async function getTxn(id: string) {
  const r = await db.execute(
    sql`select payee_display, category_id, is_transfer, applied_rule_id from "transaction" where id = ${id}`,
  );
  return r.rows[0] as {
    payee_display: string | null;
    category_id: string | null;
    is_transfer: boolean;
    applied_rule_id: string | null;
  };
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

function rule(over: Partial<PayeeRule>): PayeeRule {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    householdId: '00000000-0000-4000-8000-0000000000aa',
    accountId: null,
    matchText: 'x',
    matchType: 'contains',
    amountMinCents: null,
    amountMaxCents: null,
    renameTo: null,
    setsCategoryId: null,
    setsTransfer: null,
    priority: 0,
    enabled: true,
    ...over,
  } as PayeeRule;
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  engine = await import('./engine.js');
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();

  await db.execute(
    sql`truncate payee_rule, "transaction", import_row, bank_import, category, category_group, account, institution, import_profile, session, app_user, household cascade`,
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

  await db.execute(
    sql`insert into import_profile (key, description, version) values ('p', 'p', 1) on conflict (key) do nothing`,
  );
  const inst = await db.execute(
    sql`insert into institution (household_id, name) values (${householdId}, 'Bank') returning id`,
  );
  const acct = await db.execute(sql`
    insert into account (household_id, institution_id, import_profile_id, name, type)
    values (${householdId}, ${(inst.rows[0] as { id: string }).id}, (select id from import_profile where key = 'p'), 'Mine', 'credit_card')
    returning id`);
  accountId = (acct.rows[0] as { id: string }).id;
  catA = await insertCategory(householdId, 'A');
  catB = await insertCategory(householdId, 'B');
  otherCat = await insertCategory(otherHouseholdId, 'Secret');
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`delete from "transaction"`);
  await db.execute(sql`delete from payee_rule`);
});

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { cookie }, ...(payload ? { payload: payload as object } : {}) });

const tx = (payeeRaw: string, amountCents = -500n) => ({ accountId: 'acct', payeeRaw, amountCents });

describe('ruleMatches', () => {
  it('contains is case-insensitive', () => {
    expect(engine.ruleMatches(rule({ matchText: 'changed changed' }), tx('XX CHANGED Changed YY'))).toBe(true);
    expect(engine.ruleMatches(rule({ matchText: 'zzz' }), tx('abc'))).toBe(false);
  });
  it('starts / equals', () => {
    expect(engine.ruleMatches(rule({ matchType: 'starts', matchText: 'amzn' }), tx('AMZN Mktp'))).toBe(true);
    expect(engine.ruleMatches(rule({ matchType: 'starts', matchText: 'mktp' }), tx('AMZN Mktp'))).toBe(false);
    expect(engine.ruleMatches(rule({ matchType: 'equals', matchText: 'amzn mktp' }), tx('AMZN Mktp'))).toBe(true);
    expect(engine.ruleMatches(rule({ matchType: 'equals', matchText: 'amzn' }), tx('AMZN Mktp'))).toBe(false);
  });
  it('regex', () => {
    expect(engine.ruleMatches(rule({ matchType: 'regex', matchText: '^amzn.*\\d{2}$' }), tx('AMZN Mktp 12'))).toBe(true);
    expect(engine.ruleMatches(rule({ matchType: 'regex', matchText: '^\\d+$' }), tx('AMZN'))).toBe(false);
  });
  it('amount range is inclusive', () => {
    const r = rule({ amountMinCents: -1000n, amountMaxCents: -500n });
    expect(engine.ruleMatches(r, tx('x', -1000n))).toBe(true);
    expect(engine.ruleMatches(r, tx('x', -500n))).toBe(true);
    expect(engine.ruleMatches(r, tx('x', -499n))).toBe(false);
    expect(engine.ruleMatches(r, tx('x', -1001n))).toBe(false);
  });
  it('account scope', () => {
    expect(engine.ruleMatches(rule({ accountId: 'other' }), tx('x'))).toBe(false);
    expect(engine.ruleMatches(rule({ accountId: 'acct' }), tx('x'))).toBe(true);
  });
});

describe('applyRules', () => {
  it('returns rename + transfer patch', () => {
    const r = rule({ matchText: 'Changed Changed', renameTo: 'Changed', setsTransfer: true });
    expect(engine.applyRules(tx('Changed Changed 99'), [r])).toEqual({
      payeeDisplay: 'Changed',
      isTransfer: true,
      appliedRuleId: r.id,
    });
  });
  it('lower priority number wins for category', () => {
    const hi = rule({ id: '00000000-0000-4000-8000-000000000002', priority: 5, setsCategoryId: catB });
    const lo = rule({ id: '00000000-0000-4000-8000-000000000003', priority: 1, setsCategoryId: catA });
    const out = engine.applyRules(tx('x'), [hi, lo]);
    expect(out.categoryId).toBe(catA);
    expect(out.appliedRuleId).toBe(lo.id);
  });
  it('ignores disabled rules', () => {
    expect(engine.applyRules(tx('x'), [rule({ enabled: false, renameTo: 'N' })])).toEqual({});
  });
  it('later rule can fill a field the first did not set', () => {
    const a = rule({ id: '00000000-0000-4000-8000-000000000002', priority: 1, renameTo: 'N' });
    const b = rule({ id: '00000000-0000-4000-8000-000000000003', priority: 2, setsCategoryId: catA });
    expect(engine.applyRules(tx('x'), [b, a])).toEqual({ payeeDisplay: 'N', categoryId: catA, appliedRuleId: a.id });
  });
});

describe('routes', () => {
  it('rejects an invalid regex with 400', async () => {
    const res = await call('POST', '/api/rules', { matchText: '(unclosed', matchType: 'regex', priority: 1, renameTo: 'x' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid regex' });
  });

  it('rejects an invalid regex on PATCH', async () => {
    const created = await call('POST', '/api/rules', { matchText: 'ok', matchType: 'regex', priority: 1, renameTo: 'x' });
    expect(created.statusCode).toBe(201);
    const res = await call('PATCH', `/api/rules/${created.json().id}`, { matchText: '[' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid regex' });
  });

  it('rejects a cross-household category with 400', async () => {
    const res = await call('POST', '/api/rules', { matchText: 'x', matchType: 'contains', priority: 1, setsCategoryId: otherCat });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'category not found' });
  });

  it('CRUD and 404s', async () => {
    const created = await call('POST', '/api/rules', {
      matchText: 'amzn', matchType: 'contains', priority: 2, renameTo: 'Amazon',
      amountMinCents: '-1000', amountMaxCents: null,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json()).toMatchObject({ renameTo: 'Amazon', amountMinCents: '-1000', enabled: true });
    const list = await call('GET', '/api/rules');
    expect(list.json()).toHaveLength(1);
    const p = await call('PATCH', `/api/rules/${id}`, { enabled: false });
    expect(p.json().enabled).toBe(false);
    expect((await call('PATCH', `/api/rules/${MISSING}`, { enabled: false })).statusCode).toBe(404);
    expect((await call('DELETE', '/api/rules/not-a-uuid')).statusCode).toBe(404);
    expect((await call('DELETE', `/api/rules/${MISSING}`)).statusCode).toBe(404);
    const del = await call('DELETE', `/api/rules/${id}`);
    expect(del.statusCode).toBe(200);
    expect((await call('GET', '/api/rules')).json()).toHaveLength(0);
  });

  it('rejects min > max and over-long cents', async () => {
    const base = { matchText: 'x', matchType: 'contains', priority: 1, renameTo: 'x' };
    expect((await call('POST', '/api/rules', { ...base, amountMinCents: '10', amountMaxCents: '5' })).statusCode).toBe(400);
    expect((await call('POST', '/api/rules', { ...base, amountMinCents: '5', amountMaxCents: '5' })).statusCode).toBe(201);
    expect((await call('POST', '/api/rules', { ...base, amountMaxCents: '1'.repeat(20) })).statusCode).toBe(400);
    const id = (await call('POST', '/api/rules', base)).json().id;
    expect((await call('POST', '/api/rules', { ...base, amountMinCents: 'abc', amountMaxCents: '5' })).statusCode).toBe(400);
    expect((await call('POST', '/api/rules', { ...base, amountMinCents: '1.5', amountMaxCents: '5' })).statusCode).toBe(400);
    expect((await call('POST', '/api/rules/preview', { ...base, amountMinCents: 'abc', amountMaxCents: '5' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/rules/${id}`, { amountMinCents: 'abc', amountMaxCents: '5' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/rules/${id}`, { amountMinCents: '9', amountMaxCents: '1' })).statusCode).toBe(400);
  });

  it('deleting a rule clears its effects on transactions', async () => {
    const created = await call('POST', '/api/rules', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    const t = await insertTxn({ payeeRaw: 'NETFLIX 1' });
    await engine.rerunRules(householdId, { dryRun: false, includeManual: false });
    expect((await getTxn(t)).payee_display).toBe('Netflix');
    const del = await call('DELETE', `/api/rules/${created.json().id}`);
    expect(del.statusCode).toBe(200);
    expect(await getTxn(t)).toMatchObject({ payee_display: null, applied_rule_id: null });
  });

  it('blocks deleting a category used by a rule (409); unused still 204', async () => {
    const used = await insertCategory(householdId, 'UsedByRule');
    const unused = await insertCategory(householdId, 'Unused');
    const created = await call('POST', '/api/rules', { matchText: 'x', matchType: 'contains', priority: 1, setsCategoryId: used });
    expect(created.statusCode).toBe(201);
    const blocked = await call('DELETE', `/api/categories/${used}`);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({ error: 'category has transactions; archive it instead' });
    expect((await call('DELETE', `/api/categories/${unused}`)).statusCode).toBe(204);
  });

  it('does not touch another household rule', async () => {
    const res = await db.execute(sql`
      insert into payee_rule (household_id, match_text, match_type, priority)
      values (${otherHouseholdId}, 'x', 'contains', 1) returning id`);
    const id = (res.rows[0] as { id: string }).id;
    expect((await call('DELETE', `/api/rules/${id}`)).statusCode).toBe(404);
    expect((await call('PATCH', `/api/rules/${id}`, { enabled: false })).statusCode).toBe(404);
    expect((await call('GET', '/api/rules')).json()).toHaveLength(0);
  });
});

describe('rerunRules', () => {
  it('skips manually edited rows and counts them', async () => {
    await call('POST', '/api/rules', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    const auto = await insertTxn({ payeeRaw: 'NETFLIX 1' });
    const manual = await insertTxn({ payeeRaw: 'NETFLIX 2', manual: true, payeeDisplay: 'Mine' });
    const out = await engine.rerunRules(householdId, { dryRun: false, includeManual: false });
    expect(out).toEqual({ changed: 1, skippedManual: 1 });
    expect((await getTxn(auto)).payee_display).toBe('Netflix');
    expect((await getTxn(manual)).payee_display).toBe('Mine');
    const incl = await engine.rerunRules(householdId, { dryRun: false, includeManual: true });
    expect(incl.changed).toBe(1);
    expect((await getTxn(manual)).payee_display).toBe('Netflix');
  });

  it('is idempotent and dry run writes nothing', async () => {
    const created = await call('POST', '/api/rules', {
      matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix', setsCategoryId: catA, setsTransfer: true,
    });
    const ruleId = created.json().id as string;
    const t = await insertTxn({ payeeRaw: 'NETFLIX 1' });
    expect(await engine.rerunRules(householdId, { dryRun: true, includeManual: false })).toEqual({ changed: 1, skippedManual: 0 });
    expect((await getTxn(t)).payee_display).toBeNull();
    expect(await engine.rerunRules(householdId, { dryRun: false, includeManual: false })).toEqual({ changed: 1, skippedManual: 0 });
    expect(await getTxn(t)).toEqual({ payee_display: 'Netflix', category_id: catA, is_transfer: true, applied_rule_id: ruleId });
    expect(await engine.rerunRules(householdId, { dryRun: false, includeManual: false })).toEqual({ changed: 0, skippedManual: 0 });
  });

  it('recomputes from rules alone: deleting the rule clears its effects', async () => {
    const created = await call('POST', '/api/rules', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    const t = await insertTxn({ payeeRaw: 'NETFLIX 1' });
    await engine.rerunRules(householdId, { dryRun: false, includeManual: false });
    // Raw delete (bypasses the route's post-delete rerun) so the rerun itself is what clears effects.
    await db.execute(sql`delete from payee_rule where id = ${created.json().id}`);
    const out = await engine.rerunRules(householdId, { dryRun: false, includeManual: false });
    expect(out.changed).toBe(1);
    expect(await getTxn(t)).toMatchObject({ payee_display: null, applied_rule_id: null });
  });

  it('POST /api/rules/apply returns counts', async () => {
    await call('POST', '/api/rules', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    await insertTxn({ payeeRaw: 'NETFLIX 1' });
    await insertTxn({ payeeRaw: 'NETFLIX 2', manual: true });
    const res = await call('POST', '/api/rules/apply');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ changed: 1, skippedManual: 1 });
  });

  /** A confirmed card-payment pair across two accounts, as transfers/service.ts confirm writes it. */
  async function insertPair(): Promise<[string, string]> {
    const inst = await db.execute(
      sql`insert into institution (household_id, name) values (${householdId}, ${'Bank2-' + seq}) returning id`,
    );
    const acct2 = await db.execute(sql`
      insert into account (household_id, institution_id, import_profile_id, name, type)
      values (${householdId}, ${(inst.rows[0] as { id: string }).id}, (select id from import_profile where key = 'p'), ${'Checking ' + seq}, 'checking')
      returning id`);
    const acct2Id = (acct2.rows[0] as { id: string }).id;
    const out = await insertTxn({ payeeRaw: 'PAYMENT TO CARD', amount: '-10000' });
    seq += 1;
    const inRes = await db.execute(sql`
      insert into "transaction" (household_id, account_id, posted_on, amount_cents, payee_raw, base_key, occurrence, dedupe_key)
      values (${householdId}, ${acct2Id}, '2026-11-05', '10000', 'PAYMENT THANK YOU', ${'bk' + seq}, 1, ${'dk' + seq})
      returning id`);
    const inn = (inRes.rows[0] as { id: string }).id;
    await db.execute(sql`update "transaction" set transfer_pair_id = ${inn}, is_transfer = true where id = ${out}`);
    await db.execute(sql`update "transaction" set transfer_pair_id = ${out}, is_transfer = true where id = ${inn}`);
    return [out, inn];
  }

  const pairState = async (id: string) =>
    (await db.execute(sql`select transfer_pair_id as p, is_transfer as t from "transaction" where id = ${id}`))
      .rows[0] as { p: string | null; t: boolean };

  it('confirmed transfer pairs keep is_transfer after a rule delete', async () => {
    const created = await call('POST', '/api/rules', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    const [out, inn] = await insertPair();
    expect((await call('DELETE', `/api/rules/${created.json().id}`)).statusCode).toBe(200);
    expect(await pairState(out)).toEqual({ p: inn, t: true });
    expect(await pairState(inn)).toEqual({ p: out, t: true });
  });

  it('confirmed transfer pairs keep is_transfer after POST /api/rules/apply, even against a setsTransfer=false rule', async () => {
    await call('POST', '/api/rules', { matchText: 'payment', matchType: 'contains', priority: 1, renameTo: 'Card payment', setsTransfer: false });
    const [out, inn] = await insertPair();
    const res = await call('POST', '/api/rules/apply');
    expect(res.statusCode).toBe(200);
    expect(await pairState(out)).toEqual({ p: inn, t: true });
    expect(await pairState(inn)).toEqual({ p: out, t: true });
    // Rename still applies to a paired row; only is_transfer is pinned.
    expect((await getTxn(out)).payee_display).toBe('Card payment');
    // Idempotent: a second run sees nothing to change.
    expect((await call('POST', '/api/rules/apply')).json()).toEqual({ changed: 0, skippedManual: 0 });
  });

  it('POST /api/rules/preview does not count is_transfer changes on a paired row', async () => {
    await insertPair();
    const res = await call('POST', '/api/rules/preview', { matchText: 'payment', matchType: 'contains', priority: 1, setsTransfer: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ changed: 0 });
  });

  it('POST /api/rules/preview counts without writing', async () => {
    const a = await insertTxn({ payeeRaw: 'NETFLIX 1' });
    await insertTxn({ payeeRaw: 'NETFLIX 2', payeeDisplay: 'Netflix' }); // already equal: no change
    await insertTxn({ payeeRaw: 'NETFLIX 3', manual: true });
    await insertTxn({ payeeRaw: 'OTHER' });
    const res = await call('POST', '/api/rules/preview', { matchText: 'netflix', matchType: 'contains', priority: 1, renameTo: 'Netflix' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ changed: 1 });
    expect((await getTxn(a)).payee_display).toBeNull();
    const bad = await call('POST', '/api/rules/preview', { matchText: '(', matchType: 'regex', priority: 1, renameTo: 'x' });
    expect(bad.statusCode).toBe(400);
  });
});
