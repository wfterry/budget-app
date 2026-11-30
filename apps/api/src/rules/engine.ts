import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { payeeRule, transaction } from '../db/schema.js';

export type PayeeRule = typeof payeeRule.$inferSelect;

export interface TxInput {
  accountId: string;
  payeeRaw: string;
  amountCents: bigint;
}

export interface TxPatch {
  payeeDisplay?: string;
  categoryId?: string;
  isTransfer?: boolean;
  appliedRuleId?: string;
}

const regexCache = new Map<string, RegExp | null>();

function compiled(pattern: string): RegExp | null {
  let re = regexCache.get(pattern);
  if (re === undefined) {
    try {
      re = new RegExp(pattern, 'i');
    } catch {
      re = null;
    }
    if (regexCache.size > 500) regexCache.clear();
    regexCache.set(pattern, re);
  }
  return re;
}

/** Case-insensitive match on payee_raw only; amount range inclusive. */
export function ruleMatches(rule: PayeeRule, tx: TxInput): boolean {
  if (rule.accountId !== null && rule.accountId !== tx.accountId) return false;
  if (rule.amountMinCents !== null && tx.amountCents < rule.amountMinCents) return false;
  if (rule.amountMaxCents !== null && tx.amountCents > rule.amountMaxCents) return false;
  const text = rule.matchText.toLowerCase();
  const payee = tx.payeeRaw.toLowerCase();
  switch (rule.matchType) {
    case 'contains':
      return payee.includes(text);
    case 'starts':
      return payee.startsWith(text);
    case 'equals':
      return payee === text;
    case 'regex':
      // Owner-entered regex is a self-inflicted risk in this single-owner app; multi-user would need RE2 or a worker timeout.
      return compiled(rule.matchText)?.test(tx.payeeRaw) ?? false;
    default:
      return false;
  }
}

/** Priority ascending, then id ascending. First matching rule per field wins. */
export function applyRules(tx: TxInput, rules: PayeeRule[]): TxPatch {
  const sorted = rules
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const patch: TxPatch = {};
  let nameRule: string | undefined;
  let catRule: string | undefined;
  let transferRule: string | undefined;
  for (const r of sorted) {
    if (!ruleMatches(r, tx)) continue;
    if (patch.payeeDisplay === undefined && r.renameTo !== null) {
      patch.payeeDisplay = r.renameTo;
      nameRule = r.id;
    }
    if (patch.categoryId === undefined && r.setsCategoryId !== null) {
      patch.categoryId = r.setsCategoryId;
      catRule = r.id;
    }
    if (patch.isTransfer === undefined && r.setsTransfer !== null) {
      patch.isTransfer = r.setsTransfer;
      transferRule = r.id;
    }
  }
  const applied = nameRule ?? catRule ?? transferRule;
  if (applied) patch.appliedRuleId = applied;
  return patch;
}

/** Recomputes every eligible transaction from the rules alone (paired transfers keep is_transfer). */
export async function rerunRules(
  householdId: string,
  opts: { dryRun: boolean; includeManual: boolean },
): Promise<{ changed: number; skippedManual: number }> {
  const rules = await db.select().from(payeeRule).where(eq(payeeRule.householdId, householdId));
  const rows = await db
    .select()
    .from(transaction)
    .where(eq(transaction.householdId, householdId))
    .orderBy(asc(transaction.id));

  let changed = 0;
  let skippedManual = 0;
  const writes: { id: string; set: Partial<typeof transaction.$inferInsert> }[] = [];
  for (const row of rows) {
    if (row.manuallyEdited && !opts.includeManual) {
      skippedManual += 1;
      continue;
    }
    const r = applyRules(row, rules);
    const next = {
      payeeDisplay: r.payeeDisplay ?? null,
      categoryId: r.categoryId ?? null,
      // A confirmed transfer pair (transfer_pair_id set) stays a transfer whatever the rules say;
      // only unpairing may clear it.
      isTransfer: row.transferPairId !== null ? true : (r.isTransfer ?? false),
      appliedRuleId: r.appliedRuleId ?? null,
    };
    if (
      next.payeeDisplay !== row.payeeDisplay ||
      next.categoryId !== row.categoryId ||
      next.isTransfer !== row.isTransfer ||
      next.appliedRuleId !== row.appliedRuleId
    ) {
      changed += 1;
      writes.push({ id: row.id, set: next });
    }
  }
  if (!opts.dryRun && writes.length > 0) {
    await db.transaction(async (trx) => {
      for (const w of writes) {
        await trx
          .update(transaction)
          .set(w.set)
          .where(
            and(
              eq(transaction.id, w.id),
              eq(transaction.householdId, householdId),
              ...(opts.includeManual ? [] : [eq(transaction.manuallyEdited, false)]),
            ),
          );
      }
    });
  }
  return { changed, skippedManual };
}
