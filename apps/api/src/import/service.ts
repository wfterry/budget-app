import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { ImportProfile } from '@budget/shared';
import { db } from '../db/client.js';
import { account, bankImport, importProfile, importRow, payeeRule, transaction } from '../db/schema.js';
import { assignDedupeKeys, classifyAgainstHistory, type DedupeStatus, type ExistingKey } from './dedupe.js';
import { applyRules } from '../rules/engine.js';
import { getProfile } from './profiles/index.js';
import { genericCsvProfile, type GenericMapping } from './profiles/generic-csv.js';

/** An expected failure with the HTTP status and body the route should send. */
export class ImportError extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: { error: string },
  ) {
    super(body.error);
  }
}

/** A parsed row with its dedupe keys and status, as written to `import_row`. */
export interface StagedRow {
  /** 1-based ordinal of the row among the file's parsed rows, in file order. */
  rowIndex: number;
  postedOn: string;
  transactionDate: string | null;
  amountCents: bigint;
  payeeRaw: string;
  memoRaw: string | null;
  bankReference: string | null;
  balanceAfterCents: bigint | null;
  suggestedCategory: string | null;
  baseKey: string;
  occurrence: number;
  dedupeKey: string;
  status: DedupeStatus;
  /** Rule results, computed at preview and copied to `transaction` at confirm. */
  payeeDisplay: string | null;
  categoryId: string | null;
  isTransfer: boolean;
  appliedRuleId: string | null;
}

export interface PreviewResult {
  importId: string;
  counts: { new: number; duplicate: number; flagged: number; errors: number };
  flaggedRows: string[];
  errorRows: { line: number; message: string }[];
}

export interface ConfirmResult {
  inserted: number;
  skipped: number;
}

/**
 * Runs the account's rules (household-wide plus this account's) over the
 * staged rows and records the results on them. Rules are not re-run at confirm.
 */
export async function applyRulesToRows(
  householdId: string,
  accountId: string,
  rows: Omit<StagedRow, 'payeeDisplay' | 'categoryId' | 'isTransfer' | 'appliedRuleId'>[],
): Promise<StagedRow[]> {
  const rules = await db
    .select()
    .from(payeeRule)
    .where(
      and(
        eq(payeeRule.householdId, householdId),
        or(isNull(payeeRule.accountId), eq(payeeRule.accountId, accountId)),
      ),
    );
  return rows.map((r) => {
    const patch = applyRules({ accountId, payeeRaw: r.payeeRaw, amountCents: r.amountCents }, rules);
    return {
      ...r,
      payeeDisplay: patch.payeeDisplay ?? null,
      categoryId: patch.categoryId ?? null,
      isTransfer: patch.isTransfer ?? false,
      appliedRuleId: patch.appliedRuleId ?? null,
    };
  });
}

const DATE_FORMATS = new Set(['MM/DD/YY', 'MM/DD/YYYY']);
const SIGNS = new Set(['signed', 'debit_credit']);

function asGenericMapping(value: unknown): GenericMapping | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const m = value as Record<string, unknown>;
  const isStr = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (!isStr(m.postedOn) || !isStr(m.amount) || !isStr(m.payee)) return undefined;
  if (typeof m.date_format !== 'string' || !DATE_FORMATS.has(m.date_format)) return undefined;
  if (typeof m.sign !== 'string' || !SIGNS.has(m.sign)) return undefined;
  if (m.type !== undefined && !isStr(m.type)) return undefined;
  return m as unknown as GenericMapping;
}

function resolveProfile(key: string, columnMapping: unknown): ImportProfile {
  if (key === 'generic_csv') {
    const mapping = asGenericMapping(columnMapping);
    if (!mapping) throw new ImportError(400, { error: 'account has no valid column mapping' });
    return genericCsvProfile(mapping);
  }
  const profile = getProfile(key);
  if (!profile) throw new ImportError(400, { error: 'unknown import profile' });
  return profile;
}

const INSERT_CHUNK = 1000;

export async function previewImport(input: {
  householdId: string;
  accountId: string;
  filename: string;
  file: Buffer;
}): Promise<PreviewResult> {
  const { householdId, accountId } = input;

  const [acct] = await db
    .select({ profileKey: importProfile.key, columnMapping: account.columnMapping })
    .from(account)
    .innerJoin(importProfile, eq(importProfile.id, account.importProfileId))
    .where(and(eq(account.id, accountId), eq(account.householdId, householdId)))
    .limit(1);
  if (!acct) throw new ImportError(404, { error: 'not found' });

  const profile = resolveProfile(acct.profileKey, acct.columnMapping);

  const fileSha256 = createHash('sha256').update(input.file).digest('hex');
  const [already] = await db
    .select({ id: bankImport.id })
    .from(bankImport)
    .where(
      and(
        eq(bankImport.accountId, accountId),
        eq(bankImport.fileSha256, fileSha256),
        eq(bankImport.status, 'confirmed'),
      ),
    )
    .limit(1);
  if (already) throw new ImportError(409, { error: 'file already imported' });

  const parsed = profile.parse(input.file.toString('utf8'));
  const keys = assignDedupeKeys(accountId, parsed.rows);

  // History: this account's stored rows on the days present in the file.
  const days = [...new Set(parsed.rows.map((r) => r.postedOn))];
  const existing: ExistingKey[] =
    days.length === 0
      ? []
      : await db
          .select({
            postedOn: transaction.postedOn,
            baseKey: transaction.baseKey,
            occurrence: transaction.occurrence,
          })
          .from(transaction)
          .where(and(eq(transaction.accountId, accountId), inArray(transaction.postedOn, days)));

  const { statuses, flagged } = classifyAgainstHistory(keys, existing);

  const staged = await applyRulesToRows(
    householdId,
    accountId,
    keys.map((k, i) => ({
      rowIndex: i + 1,
      postedOn: k.row.postedOn,
      transactionDate: k.row.transactionDate ?? null,
      amountCents: k.row.amountCents,
      payeeRaw: k.row.payeeRaw,
      memoRaw: k.row.memoRaw ?? null,
      bankReference: k.row.bankReference ?? null,
      balanceAfterCents: k.row.balanceAfterCents ?? null,
      suggestedCategory: k.row.suggestedCategory ?? null,
      baseKey: k.baseKey,
      occurrence: k.occurrence,
      dedupeKey: k.dedupeKey,
      status: statuses.get(k.dedupeKey)!,
    })),
  );

  const newCount = staged.filter((r) => r.status === 'new').length;
  const sortedDays = [...days].sort();

  const importId = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(bankImport)
      .values({
        householdId,
        accountId,
        fileSha256,
        filename: input.filename,
        status: 'preview',
        dateFrom: sortedDays[0] ?? null,
        dateTo: sortedDays[sortedDays.length - 1] ?? null,
        rowsTotal: staged.length,
        rowsNew: newCount,
        rowsDuplicate: staged.length - newCount,
        rowsFlagged: flagged.length,
      })
      .returning({ id: bankImport.id });
    const id = created!.id;
    for (let i = 0; i < staged.length; i += INSERT_CHUNK) {
      await tx.insert(importRow).values(staged.slice(i, i + INSERT_CHUNK).map((r) => ({ ...r, importId: id })));
    }
    return id;
  });

  return {
    importId,
    counts: {
      new: newCount,
      duplicate: staged.length - newCount,
      flagged: flagged.length,
      errors: parsed.errors.length,
    },
    flaggedRows: flagged,
    errorRows: parsed.errors.map((e) => ({ line: e.line, message: e.message })),
  };
}

/**
 * Writes the import's staged `new` rows into `transaction` in one DB
 * transaction. Only `import_row` is read; the file is never re-parsed.
 * `skipped` = staged rows not inserted (duplicates, plus any `new` row whose
 * dedupe key was stored after the preview was built).
 */
export async function confirmImport(householdId: string, importId: string): Promise<ConfirmResult> {
  return db.transaction(async (tx) => {
    const [imp] = await tx
      .select({
        id: bankImport.id,
        accountId: bankImport.accountId,
        householdId: bankImport.householdId,
        fileSha256: bankImport.fileSha256,
        status: bankImport.status,
      })
      .from(bankImport)
      .where(and(eq(bankImport.id, importId), eq(bankImport.householdId, householdId)))
      .for('update');
    if (!imp) throw new ImportError(404, { error: 'not found' });
    if (imp.status !== 'preview') throw new ImportError(409, { error: 'already confirmed' });

    // Serialize confirms per account, and re-check ownership.
    const [acct] = await tx
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.id, imp.accountId), eq(account.householdId, householdId)))
      .for('update');
    if (!acct) throw new ImportError(404, { error: 'not found' });

    const [sameFile] = await tx
      .select({ id: bankImport.id })
      .from(bankImport)
      .where(
        and(
          eq(bankImport.accountId, imp.accountId),
          eq(bankImport.fileSha256, imp.fileSha256),
          eq(bankImport.status, 'confirmed'),
        ),
      )
      .limit(1);
    if (sameFile) throw new ImportError(409, { error: 'file already imported' });

    const inserted = await tx.execute(sql`
      insert into "transaction" (
        household_id, account_id, import_id, transaction_date, posted_on, amount_cents,
        payee_raw, memo_raw, bank_reference, balance_after_cents, suggested_category,
        base_key, occurrence, dedupe_key,
        payee_display, category_id, is_transfer, applied_rule_id, manually_edited
      )
      select ${householdId}::uuid, ${imp.accountId}::uuid, r.import_id, r.transaction_date, r.posted_on,
             r.amount_cents, r.payee_raw, r.memo_raw, r.bank_reference, r.balance_after_cents,
             r.suggested_category, r.base_key, r.occurrence, r.dedupe_key,
             r.payee_display, r.category_id, r.is_transfer, r.applied_rule_id, false
      from import_row r
      where r.import_id = ${imp.id} and r.status = 'new'
      order by r.row_index
      on conflict (account_id, dedupe_key) do nothing
      returning id`);
    const insertedCount = inserted.rows.length;

    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(importRow)
      .where(eq(importRow.importId, imp.id));

    await tx
      .update(bankImport)
      .set({
        status: 'confirmed',
        confirmedAt: new Date(),
        rowsTotal: total!,
        rowsNew: insertedCount,
        rowsDuplicate: total! - insertedCount,
      })
      .where(eq(bankImport.id, imp.id));

    return { inserted: insertedCount, skipped: total! - insertedCount };
  });
}
