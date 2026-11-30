import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) throw new Error('DATABASE_URL_TEST is required to run tests');
process.env.DATABASE_URL = testUrl;

const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery staple';

const FIXTURE = readFileSync(
  fileURLToPath(new URL('../../../../tests/fixtures/chase_disney_card.csv', import.meta.url)),
  'utf8',
);
const FIXTURE_LINES = FIXTURE.trimEnd().split('\n');
const HEADER = FIXTURE_LINES[0]!;
const DATA_LINES = FIXTURE_LINES.slice(1);

/** ISO post date of a Chase fixture data line (column 2, MM/DD/YYYY). */
function postedOn(line: string): string {
  const [mm, dd, yyyy] = line.split(',')[1]!.split('/');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * "30-day" download: only the most recent days of the fixture (posted on or
 * after 2026-11-20), whole days only, in the bank's original order. It
 * includes 2026-11-26, the day with the two identical 365 VEND rows.
 * "60-day" download: the full fixture, which adds the older days.
 */
const RECENT_CUTOFF = '2026-11-20';
const SHORT_LINES = DATA_LINES.filter((l) => postedOn(l) >= RECENT_CUTOFF);
const SHORT_FILE = [HEADER, ...SHORT_LINES].join('\n') + '\n';

type Db = (typeof import('../db/client.js'))['db'];

let app: FastifyInstance;
let db: Db;
let cookie: string;
let householdId: string;
let accountId: string;

const BOUNDARY = '----budgettestboundary';

function multipart(fields: Record<string, string>, file?: { name?: string; content: string }) {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  }
  if (file) {
    parts.push(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${file.name ?? 'statement.csv'}"\r\n` +
        `Content-Type: text/csv\r\n\r\n${file.content}\r\n`,
    );
  }
  parts.push(`--${BOUNDARY}--\r\n`);
  return parts.join('');
}

function preview(acct: string, content?: string, opts: { fileFirst?: boolean } = {}) {
  let payload: string;
  if (opts.fileFirst && content !== undefined) {
    payload =
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="s.csv"\r\n` +
      `Content-Type: text/csv\r\n\r\n${content}\r\n` +
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="accountId"\r\n\r\n${acct}\r\n` +
      `--${BOUNDARY}--\r\n`;
  } else {
    payload = multipart({ accountId: acct }, content === undefined ? undefined : { content });
  }
  return app.inject({
    method: 'POST',
    url: '/api/imports/preview',
    headers: { cookie, 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload,
  });
}

function confirm(importId: string) {
  return app.inject({ method: 'POST', url: `/api/imports/${importId}/confirm`, headers: { cookie } });
}

async function count(query: ReturnType<typeof sql>): Promise<number> {
  const res = await db.execute(query);
  return Number((res.rows[0] as { n: string | number }).n);
}

async function txnCount(acct = accountId): Promise<number> {
  return count(sql`select count(*) as n from "transaction" where account_id = ${acct}`);
}

/** Creates an institution/profile/account for any household directly in SQL. */
async function insertAccount(hh: string, profileKey: string, columnMapping: unknown = null) {
  await db.execute(
    sql`insert into import_profile (key, description, version) values (${profileKey}, ${profileKey}, 1)
        on conflict (key) do nothing`,
  );
  const inst = await db.execute(
    sql`insert into institution (household_id, name) values (${hh}, ${'Bank ' + profileKey})
        on conflict (household_id, name) do update set name = excluded.name returning id`,
  );
  const instId = (inst.rows[0] as { id: string }).id;
  const acct = await db.execute(sql`
    insert into account (household_id, institution_id, import_profile_id, name, type, column_mapping)
    values (${hh}, ${instId}, (select id from import_profile where key = ${profileKey}),
            ${'Acct ' + profileKey}, 'credit_card', ${columnMapping === null ? null : JSON.stringify(columnMapping)}::jsonb)
    returning id`);
  return (acct.rows[0] as { id: string }).id;
}

beforeAll(async () => {
  const client = await import('../db/client.js');
  db = client.db;
  await client.runMigrations();
  const { buildServer } = await import('../server.js');
  app = buildServer();
  await app.ready();

  // Login is rate-limited, so sign in once and keep the session for every test.
  await db.execute(
    sql`truncate "transaction", import_row, bank_import, account, institution, import_profile, session, app_user, household cascade`,
  );
  const { hashPassword } = await import('../auth/password.js');
  process.env.OWNER_EMAIL = EMAIL;
  process.env.OWNER_PASSWORD_HASH = await hashPassword(PASSWORD);
  const { seedOwner } = await import('../auth/seed.js');
  await seedOwner();
  const hh = await db.execute(sql`select id from household limit 1`);
  householdId = (hh.rows[0] as { id: string }).id;

  const login = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: EMAIL, password: PASSWORD },
  });
  const raw = login.headers['set-cookie'];
  const sid = (Array.isArray(raw) ? raw : [raw]).find(
    (c) => typeof c === 'string' && c.startsWith('sid='),
  ) as string;
  cookie = sid.split(';')[0]!;
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  await db.execute(sql`truncate "transaction", import_row, bank_import, account, institution, import_profile cascade`);
  await db.execute(sql`delete from household where id <> ${householdId}`);
  accountId = await insertAccount(householdId, 'chase_card');
});

describe('import preview and confirm', () => {
  it('previews the Chase Disney fixture without writing transactions', async () => {
    const res = await preview(accountId, FIXTURE);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.importId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.counts).toEqual({ new: DATA_LINES.length, duplicate: 0, flagged: 0, errors: 0 });
    expect(body.flaggedRows).toEqual([]);
    expect(body.errorRows).toEqual([]);
    expect(await txnCount()).toBe(0);
    expect(await count(sql`select count(*) as n from import_row where import_id = ${body.importId}`)).toBe(
      DATA_LINES.length,
    );
  });

  it('accepts the file part before the accountId field', async () => {
    const res = await preview(accountId, FIXTURE, { fileFirst: true });
    expect(res.statusCode).toBe(200);
    expect(res.json().counts.new).toBe(DATA_LINES.length);
  });

  it('confirm writes exactly the new rows: transaction count equals the new count', async () => {
    const p = (await preview(accountId, FIXTURE)).json();
    const res = await confirm(p.importId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ inserted: p.counts.new, skipped: 0 });
    expect(await txnCount()).toBe(p.counts.new);

    const imp = await db.execute(
      sql`select status, confirmed_at, rows_total, rows_new, rows_duplicate, rows_flagged,
                 date_from::text as date_from, date_to::text as date_to, household_id
          from bank_import where id = ${p.importId}`,
    );
    expect(imp.rows[0]).toMatchObject({
      status: 'confirmed',
      rows_total: DATA_LINES.length,
      rows_new: DATA_LINES.length,
      rows_duplicate: 0,
      rows_flagged: 0,
      date_from: '2026-11-16',
      date_to: '2026-11-27',
      household_id: householdId,
    });
    expect((imp.rows[0] as { confirmed_at: unknown }).confirmed_at).not.toBeNull();

    const sample = await db.execute(sql`
      select household_id, import_id, transaction_date::text as transaction_date, posted_on::text as posted_on,
             amount_cents::text as amount_cents, payee_raw, suggested_category
      from "transaction" where payee_raw = 'ROVER.COM* PET SVCS.'`);
    expect(sample.rows).toEqual([
      {
        household_id: householdId,
        import_id: p.importId,
        transaction_date: '2026-11-25',
        posted_on: '2026-11-25',
        amount_cents: '-12345',
        payee_raw: 'ROVER.COM* PET SVCS.',
        suggested_category: 'Personal',
      },
    ]);
  });

  it('keeps both identical 365 VEND rows as separate transactions', async () => {
    const p = (await preview(accountId, FIXTURE)).json();
    await confirm(p.importId);
    const rows = await db.execute(sql`
      select occurrence, amount_cents::text as amount_cents, posted_on::text as posted_on, dedupe_key
      from "transaction" where payee_raw = '365 VEND' order by occurrence`);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.map((r) => (r as { occurrence: number }).occurrence)).toEqual([1, 2]);
    for (const r of rows.rows as { amount_cents: string; posted_on: string }[]) {
      expect(r.amount_cents).toBe('-290');
      expect(r.posted_on).toBe('2026-11-26');
    }
    const keys = rows.rows.map((r) => (r as { dedupe_key: string }).dedupe_key);
    expect(new Set(keys).size).toBe(2);
  });

  it('rejects a second preview of an already confirmed file with 409', async () => {
    const p = (await preview(accountId, FIXTURE)).json();
    expect((await confirm(p.importId)).statusCode).toBe(200);
    const again = await preview(accountId, FIXTURE);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'file already imported' });
    expect(await txnCount()).toBe(DATA_LINES.length);
  });

  it('rejects confirming the same import twice with 409', async () => {
    const p = (await preview(accountId, FIXTURE)).json();
    expect((await confirm(p.importId)).statusCode).toBe(200);
    const again = await confirm(p.importId);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'already confirmed' });
    expect(await txnCount()).toBe(DATA_LINES.length);
  });

  it('two previews of the same file: confirming the second after the first inserts nothing', async () => {
    const a = (await preview(accountId, FIXTURE)).json();
    const b = (await preview(accountId, FIXTURE)).json();
    expect((await confirm(a.importId)).statusCode).toBe(200);
    const res = await confirm(b.importId);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'file already imported' });
    expect(await txnCount()).toBe(DATA_LINES.length);
  });

  it('30-day then 60-day download: only the non-overlapping rows are added', async () => {
    expect(SHORT_LINES.length).toBeGreaterThan(0);
    expect(SHORT_LINES.length).toBeLessThan(DATA_LINES.length);
    expect(SHORT_LINES.filter((l) => l.includes('365 VEND'))).toHaveLength(2);

    const short = (await preview(accountId, SHORT_FILE)).json();
    expect(short.counts).toEqual({ new: SHORT_LINES.length, duplicate: 0, flagged: 0, errors: 0 });
    expect((await confirm(short.importId)).json()).toEqual({ inserted: SHORT_LINES.length, skipped: 0 });
    expect(await txnCount()).toBe(SHORT_LINES.length);

    const long = (await preview(accountId, FIXTURE)).json();
    const olderRows = DATA_LINES.length - SHORT_LINES.length;
    expect(long.counts).toEqual({ new: olderRows, duplicate: SHORT_LINES.length, flagged: 0, errors: 0 });
    expect(long.flaggedRows).toEqual([]);
    expect((await confirm(long.importId)).json()).toEqual({ inserted: olderRows, skipped: SHORT_LINES.length });

    expect(await txnCount()).toBe(DATA_LINES.length);
    expect(await count(sql`select count(*) as n from "transaction" where payee_raw = '365 VEND'`)).toBe(2);
    expect(
      await count(sql`select count(*) as n from "transaction" where import_id = ${long.importId}
                      and posted_on >= ${RECENT_CUTOFF}::date`),
    ).toBe(0);
  });

  it('reports parse errors per line and does not stage those rows', async () => {
    const bad = [HEADER, DATA_LINES[0], '11/25/2026,11/26/2026,BROKEN,Gas,Sale,not-money,', DATA_LINES[1]].join(
      '\n',
    );
    const res = await preview(accountId, bad);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.counts).toEqual({ new: 2, duplicate: 0, flagged: 0, errors: 1 });
    expect(body.errorRows).toHaveLength(1);
    expect(body.errorRows[0].line).toBe(3);
    expect(typeof body.errorRows[0].message).toBe('string');
    expect(await count(sql`select count(*) as n from import_row where import_id = ${body.importId}`)).toBe(2);
    expect((await confirm(body.importId)).json()).toEqual({ inserted: 2, skipped: 0 });
  });

  it('flags a partial-day overlap in the preview', async () => {
    // History has both 365 VEND rows; the new file has only one of them.
    const p = (await preview(accountId, FIXTURE)).json();
    await confirm(p.importId);
    const vend = DATA_LINES.find((l) => l.includes('365 VEND'))!;
    const res = await preview(accountId, [HEADER, vend].join('\n'));
    expect(res.statusCode).toBe(200);
    expect(res.json().counts).toEqual({ new: 0, duplicate: 1, flagged: 1, errors: 0 });
    expect(res.json().flaggedRows).toEqual(['2026-11-26']);
  });

  it('parses a generic_csv account with its saved column mapping', async () => {
    const generic = await insertAccount(householdId, 'generic_csv', {
      postedOn: 'Date',
      amount: 'Amount',
      payee: 'Payee',
      date_format: 'MM/DD/YYYY',
      sign: 'signed',
    });
    const res = await preview(generic, 'Date,Payee,Amount\n11/20/2026,CORNER STORE,-4.50\n');
    expect(res.statusCode).toBe(200);
    expect(res.json().counts).toEqual({ new: 1, duplicate: 0, flagged: 0, errors: 0 });
    expect((await confirm(res.json().importId)).json()).toEqual({ inserted: 1, skipped: 0 });
    expect(await txnCount(generic)).toBe(1);
  });

  it('rejects a generic_csv account with no column mapping with 400', async () => {
    const generic = await insertAccount(householdId, 'generic_csv');
    const res = await preview(generic, 'Date,Payee,Amount\n11/20/2026,CORNER STORE,-4.50\n');
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for an account whose import profile has no parser', async () => {
    const mystery = await insertAccount(householdId, 'mystery_bank');
    const res = await preview(mystery, FIXTURE);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'unknown import profile' });
    expect(await count(sql`select count(*) as n from bank_import`)).toBe(0);
  });

  it("returns 404 when previewing into another household's account", async () => {
    const other = await db.execute(sql`insert into household (name) values ('Other') returning id`);
    const otherAccount = await insertAccount((other.rows[0] as { id: string }).id, 'chase_card');
    const res = await preview(otherAccount, FIXTURE);
    expect(res.statusCode).toBe(404);
    expect(await count(sql`select count(*) as n from bank_import`)).toBe(0);
  });

  it("returns 404 when confirming another household's import, and writes nothing", async () => {
    const other = await db.execute(sql`insert into household (name) values ('Other') returning id`);
    const otherHh = (other.rows[0] as { id: string }).id;
    const otherAccount = await insertAccount(otherHh, 'chase_card');
    // Stage an import for the other household through our own route, then move it.
    const p = (await preview(accountId, FIXTURE)).json();
    await db.execute(
      sql`update bank_import set household_id = ${otherHh}, account_id = ${otherAccount} where id = ${p.importId}`,
    );
    const res = await confirm(p.importId);
    expect(res.statusCode).toBe(404);
    expect(await count(sql`select count(*) as n from "transaction"`)).toBe(0);
    const status = await db.execute(sql`select status from bank_import where id = ${p.importId}`);
    expect((status.rows[0] as { status: string }).status).toBe('preview');
  });

  it('returns 404 for a malformed or unknown import id', async () => {
    expect((await confirm('not-a-uuid')).statusCode).toBe(404);
    expect((await confirm('00000000-0000-0000-0000-000000000000')).statusCode).toBe(404);
  });

  it('returns 404 for a malformed account id', async () => {
    expect((await preview('nope', FIXTURE)).statusCode).toBe(404);
  });

  it('returns 400 for a non-multipart request', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/imports/preview',
      headers: { cookie },
      payload: { accountId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when the file is missing', async () => {
    const res = await preview(accountId);
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when accountId is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/imports/preview',
      headers: { cookie, 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({}, { content: FIXTURE }),
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a file over 5 MB with 413', async () => {
    const big = HEADER + '\n' + 'x'.repeat(5 * 1024 * 1024 + 10);
    const res = await preview(accountId, big);
    expect(res.statusCode).toBe(413);
    expect(await count(sql`select count(*) as n from bank_import`)).toBe(0);
  });

  it('requires a session', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/imports/preview' });
    expect(res.statusCode).toBe(401);
  });
});
