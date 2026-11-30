import { and, asc, eq, gt, ilike, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { transaction, transferSuggestion } from '../db/schema.js';
import { suggestPairs, type TxRef } from './matcher.js';

export interface SuggestionDto {
  id: string;
  outTxnId: string;
  inTxnId: string;
  daysApart: number;
  outPayee: string;
  outAmountCents: string;
  outPostedOn: string;
  inPayee: string;
  inAmountCents: string;
  inPostedOn: string;
}

export interface UnmatchedDto {
  id: string;
  accountId: string;
  postedOn: string;
  payee: string;
  amountCents: string;
}

const toRef = (r: { id: string; accountId: string; postedOn: string; amountCents: bigint }): TxRef => ({
  id: r.id,
  accountId: r.accountId,
  postedOn: r.postedOn,
  amountCents: r.amountCents,
});

export async function getSuggestions(
  householdId: string,
): Promise<{ suggestions: SuggestionDto[]; unmatched: UnmatchedDto[] }> {
  const cols = {
    id: transaction.id,
    accountId: transaction.accountId,
    postedOn: transaction.postedOn,
    amountCents: transaction.amountCents,
  };
  const unpaired = and(eq(transaction.householdId, householdId), isNull(transaction.transferPairId));
  const outflows = await db
    .select(cols)
    .from(transaction)
    .where(and(unpaired, lt(transaction.amountCents, 0n), eq(transaction.isTransfer, true)));
  const inflows = await db
    .select(cols)
    .from(transaction)
    .where(
      and(
        unpaired,
        gt(transaction.amountCents, 0n),
        or(eq(transaction.isTransfer, true), ilike(transaction.payeeRaw, '%payment%')),
      ),
    );

  const pairs = suggestPairs(outflows.map(toRef), inflows.map(toRef));
  if (pairs.length > 0) {
    await db
      .insert(transferSuggestion)
      .values(pairs.map((p) => ({ householdId, outTxnId: p.outId, inTxnId: p.inId, daysApart: p.daysApart })))
      .onConflictDoNothing({ target: [transferSuggestion.outTxnId, transferSuggestion.inTxnId] });
  }

  const rows = await db.execute(sql`
    select s.id, s.out_txn_id, s.in_txn_id, s.days_apart,
           coalesce(o.payee_display, o.payee_raw) as out_payee, o.amount_cents::text as out_amount, o.posted_on::text as out_posted,
           coalesce(i.payee_display, i.payee_raw) as in_payee, i.amount_cents::text as in_amount, i.posted_on::text as in_posted
    from transfer_suggestion s
    join "transaction" o on o.id = s.out_txn_id
    join "transaction" i on i.id = s.in_txn_id
    where s.household_id = ${householdId} and s.status = 'suggested'
      and o.transfer_pair_id is null and i.transfer_pair_id is null
    order by o.posted_on, s.id`);
  const suggestions = (rows.rows as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    outTxnId: r.out_txn_id as string,
    inTxnId: r.in_txn_id as string,
    daysApart: Number(r.days_apart),
    outPayee: r.out_payee as string,
    outAmountCents: r.out_amount as string,
    outPostedOn: r.out_posted as string,
    inPayee: r.in_payee as string,
    inAmountCents: r.in_amount as string,
    inPostedOn: r.in_posted as string,
  }));

  const un = await db
    .select({ ...cols, payeeDisplay: transaction.payeeDisplay, payeeRaw: transaction.payeeRaw })
    .from(transaction)
    .where(and(unpaired, eq(transaction.isTransfer, true)))
    .orderBy(asc(transaction.postedOn), asc(transaction.id));
  const unmatched = un.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    postedOn: r.postedOn,
    payee: r.payeeDisplay ?? r.payeeRaw,
    amountCents: r.amountCents.toString(),
  }));

  return { suggestions, unmatched };
}

export type DecideResult = 'ok' | 'not_found' | 'already_decided' | 'already_paired';

export async function confirmSuggestion(householdId: string, id: string): Promise<DecideResult> {
  return db.transaction(async (tx) => {
    const [s] = await tx
      .select()
      .from(transferSuggestion)
      .where(and(eq(transferSuggestion.id, id), eq(transferSuggestion.householdId, householdId)))
      .for('update');
    if (!s) return 'not_found';
    if (s.status !== 'suggested') return 'already_decided';
    const txns = await tx
      .select({ id: transaction.id, pair: transaction.transferPairId })
      .from(transaction)
      .where(and(eq(transaction.householdId, householdId), or(eq(transaction.id, s.outTxnId), eq(transaction.id, s.inTxnId))))
      .orderBy(asc(transaction.id))
      .for('update');
    if (txns.length !== 2 || txns.some((t) => t.pair !== null)) return 'already_paired';
    await tx.update(transaction).set({ transferPairId: s.inTxnId, isTransfer: true }).where(eq(transaction.id, s.outTxnId));
    await tx.update(transaction).set({ transferPairId: s.outTxnId, isTransfer: true }).where(eq(transaction.id, s.inTxnId));
    await tx.update(transferSuggestion).set({ status: 'confirmed' }).where(eq(transferSuggestion.id, id));
    return 'ok';
  });
}

export async function rejectSuggestion(householdId: string, id: string): Promise<DecideResult> {
  const [s] = await db
    .select({ status: transferSuggestion.status })
    .from(transferSuggestion)
    .where(and(eq(transferSuggestion.id, id), eq(transferSuggestion.householdId, householdId)));
  if (!s) return 'not_found';
  const res = await db
    .update(transferSuggestion)
    .set({ status: 'rejected' })
    .where(and(eq(transferSuggestion.id, id), eq(transferSuggestion.householdId, householdId), eq(transferSuggestion.status, 'suggested')))
    .returning({ id: transferSuggestion.id });
  return res.length === 0 ? 'already_decided' : 'ok';
}
