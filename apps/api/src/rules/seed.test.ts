import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

const FIXTURE = readFileSync(
  fileURLToPath(new URL('../../../../tests/fixtures/capital_one_checking.csv', import.meta.url)),
  'utf8',
);
const HEADER = 'Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance';

type Db = (typeof import('../db/client.js'))['db'];
let db: Db;
let householdId: string;
let accountId: string;
let svc: typeof import('../import/service.js');
let seedMod: typeof import('./seed.js');

async function insertAccount(hh: string): Promise<string> {
  await db.execute(
    sql`insert into import_profile (key, description, version) values ('capital_one_checking', 'c1', 1)
        on conflict (key) do nothing`,
  );
  const inst = await db.execute(
    sql`insert into institution (household_id, name) values (${hh}, 'Cap One')
        on conflict (household_id, name) do update set name = excluded.name returning id`,
  );
  const acct = await db.execute(sql`
    insert into account (household_id, institution_id, import_profile_id, name, type)
    values (${hh}, ${(inst.rows[0] as { id: string }).id},
            (select id from import_profile where key = 'capital_one_checking'), 'Checking', 'checking')
    returning id`);
  return (acct.rows[0] as { id: string }).id;
}

function csv(lines: string[]): Buffer {
  return Buffer.from([HEADER, ...lines].join('\n') + '\n');
}

/** Imports the lines and returns the stored transactions with category names. */
async function importAndLoad(lines: string[], file?: Buffer) {
  const p = await svc.previewImport({
    householdId,
    accountId,
    filename: 't.csv',
    file: file ?? csv(lines),
  });
  await svc.confirmImport(householdId, p.importId);
  const res = await db.execute(sql`
    select t.payee_raw, t.payee_display, t.is_transfer, t.manually_edited, t.applied_rule_id, c.name as category
    from "transaction" t left join category c on c.id = t.category_id
    where t.account_id = ${accountId} order by t.payee_raw, t.id`);
  return res.rows as {
    payee_raw: string;
    payee_display: string | null;
    is_transfer: boolean;
    manually_edited: boolean;
    applied_rule_id: string | null;
    category: string | null;
  }[];
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  svc = await import('../import/service.js');
  seedMod = await import('./seed.js');
});

beforeEach(async () => {
  await db.execute(
    sql`truncate "transaction", import_row, bank_import, account, institution, import_profile, payee_rule, category, category_group, session, app_user, household cascade`,
  );
  const { seedCategories } = await import('../categories/seed.js');
  const [h] = await db.execute(sql`insert into household (name) values ('H') returning id`).then((r) => r.rows);
  householdId = (h as { id: string }).id;
  await seedCategories(householdId);
  await seedMod.seedInitialRules(householdId);
  accountId = await insertAccount(householdId);
});

describe('seedInitialRules', () => {
  const total = () => db.execute(sql`select count(*) as n from payee_rule`).then((r) => Number(r.rows[0]!.n));

  it('creates the sixteen rules once with distinct priorities; seeding twice does not duplicate', async () => {
    expect(await total()).toBe(16);
    await seedMod.seedInitialRules(householdId);
    expect(await total()).toBe(16);
    const pr = await db.execute(sql`select count(distinct priority) as n from payee_rule`);
    expect(Number(pr.rows[0]!.n)).toBe(16);
  });

  it('does not bring rules back after the owner deletes them all', async () => {
    await db.execute(sql`delete from payee_rule`);
    await seedMod.seedInitialRules(householdId);
    expect(await total()).toBe(0);
  });

  it('skips a rule with a missing category target, warns, and still creates the rest', async () => {
    await db.execute(sql`delete from payee_rule`);
    await db.execute(sql`update household set rules_seeded_at = null`);
    await db.execute(sql`delete from category where household_id = ${householdId} and name = 'Paycheck'`);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await seedMod.seedInitialRules(householdId);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ACME CORP PAYROLL'));
    warn.mockRestore();
    expect(await total()).toBe(15);
    const r = await db.execute(sql`select count(*) as n from payee_rule where match_text = 'ACME CORP PAYROLL'`);
    expect(Number(r.rows[0]!.n)).toBe(0);
  });
});

describe('rules applied at import', () => {
  it('Changed Changed gets payee_display "Changed" and is a transfer', async () => {
    const rows = await importAndLoad(['0000,Withdrawal from Changed Changed,11/27/26,Debit,16.53,278.07']);
    expect(rows[0]).toMatchObject({ payee_display: 'Changed', is_transfer: true, manually_edited: false });
    expect(rows[0]!.applied_rule_id).not.toBeNull();
  });

  it('PAYPAL to JOHN SAMPLE PURCHASE is neither Family Income nor a transfer', async () => {
    const rows = await importAndLoad(['0000,Withdrawal from PAYPAL to JOHN SAMPLE PURCHASE,11/20/26,Debit,33.8,1132.45']);
    expect(rows[0]).toMatchObject({ category: null, is_transfer: false, payee_display: null, applied_rule_id: null });
  });

  it('Zelle money received from John Sample is Family Income', async () => {
    const rows = await importAndLoad(['0000,Zelle money received from John Sample,11/20/26,Credit,100,1232.45']);
    expect(rows[0]).toMatchObject({ category: 'Family Income', is_transfer: false });
  });

  it("Zelle money received from PAT JONES gets Sam's School and is not a transfer", async () => {
    const rows = await importAndLoad(['0000,Zelle money received from PAT JONES,11/20/26,Credit,250,1382.45']);
    expect(rows[0]).toMatchObject({ category: "Sam's School", is_transfer: false });
  });

  it('applies account-scoped rules only to their own account', async () => {
    const other = await db.execute(sql`
      insert into account (household_id, institution_id, import_profile_id, name, type)
      select household_id, institution_id, import_profile_id, 'Other', 'checking' from account where id = ${accountId}
      returning id`);
    const otherId = (other.rows[0] as { id: string }).id;
    await db.execute(sql`
      insert into payee_rule (household_id, account_id, match_text, match_type, rename_to, priority)
      values (${householdId}, ${otherId}, 'Netflix', 'contains', 'Streaming', 50)`);
    const rows = await importAndLoad(['0000,Withdrawal from Netflix,11/20/26,Debit,10,100']);
    expect(rows[0]!.payee_display).toBeNull();
  });

  it('a rule scoped to this account applies to rows on this account', async () => {
    await db.execute(sql`
      insert into payee_rule (household_id, account_id, match_text, match_type, rename_to, priority)
      values (${householdId}, ${accountId}, 'Netflix', 'contains', 'Streaming', 50)`);
    const rows = await importAndLoad(['0000,Withdrawal from Netflix,11/20/26,Debit,10,100']);
    expect(rows[0]!.payee_display).toBe('Streaming');
  });

  it("another household's rule does not apply", async () => {
    const [h2] = (await db.execute(sql`insert into household (name) values ('H2') returning id`)).rows;
    await db.execute(sql`
      insert into payee_rule (household_id, match_text, match_type, rename_to, priority)
      values (${(h2 as { id: string }).id}, 'Netflix', 'contains', 'Streaming', 50)`);
    const rows = await importAndLoad(['0000,Withdrawal from Netflix,11/20/26,Debit,10,100']);
    expect(rows[0]!.payee_display).toBeNull();
  });

  it('Monthly Interest Paid is not Interest & Fees, but PURCHASE INTEREST CHARGE is', async () => {
    const rows = await importAndLoad([
      '0000,Monthly Interest Paid,11/20/26,Credit,0.5,100',
      '0000,PURCHASE INTEREST CHARGE,11/21/26,Debit,3.2,97',
    ]);
    const paid = rows.find((r) => r.payee_raw === 'Monthly Interest Paid')!;
    const charge = rows.find((r) => r.payee_raw === 'PURCHASE INTEREST CHARGE')!;
    expect(paid.category).toBeNull();
    expect(charge.category).toBe('Interest & Fees');
  });

  it('a category staged on an import_row does not block deleting that category', async () => {
    await svc.previewImport({
      householdId,
      accountId,
      filename: 't.csv',
      file: csv(['0000,Deposit from ACME CORP PAYROLL,11/20/26,Credit,100,100']),
    });
    const staged = await db.execute(sql`select category_id from import_row`);
    const catId = (staged.rows[0] as { category_id: string }).category_id;
    expect(catId).not.toBeNull();
    await db.execute(sql`delete from payee_rule`); // rules legitimately reference the category
    const { categoryInUse } = await import('../categories/usage.js');
    expect(await categoryInUse(householdId, catId)).toBe(false); // staged rows do not count
    await expect(db.execute(sql`delete from category where id = ${catId}`)).resolves.toBeDefined();
  });

  it('the Capital One fixture imports with the expected rule results', async () => {
    const rows = await importAndLoad([], Buffer.from(FIXTURE));
    const by = (re: RegExp) => {
      const m = rows.filter((r) => re.test(r.payee_raw));
      expect(m.length).toBeGreaterThan(0);
      return m;
    };
    const changed = by(/Changed Changed/);
    expect(changed.length).toBe(20);
    expect(changed.every((r) => r.payee_display === 'Changed' && r.is_transfer)).toBe(true);
    expect(by(/CHASE CREDIT CRD EPAY/).every((r) => r.is_transfer)).toBe(true);
    expect(by(/BANK OF AMERICA PAYMENT/).every((r) => r.is_transfer)).toBe(true);
    expect(by(/Acorns (Invest|Later|Round-Ups) Transfer|Deposit from Acorns/).every((r) => r.is_transfer)).toBe(true);
    const sub = by(/Subscription Acorns/);
    expect(sub.every((r) => r.category === 'Interest & Fees' && !r.is_transfer)).toBe(true);
    expect(by(/Paycheck Percentage Transfer/).every((r) => r.is_transfer)).toBe(true);
    const pay = by(/ACME CORP PAYROLL/);
    expect(pay.length).toBe(2);
    expect(pay.every((r) => r.category === 'Paycheck' && !r.is_transfer)).toBe(true);
    expect(by(/PAYPAL/).every((r) => r.category === null && !r.is_transfer)).toBe(true);
    expect(rows.every((r) => !r.manually_edited)).toBe(true);
  });
});
