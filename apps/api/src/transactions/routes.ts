import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, asc, eq, gte, lt, or, ilike } from 'drizzle-orm';
import { BulkCategorizeSchema, ListTransactionsQuerySchema, UpdateTransactionSchema, type TransactionDto } from '@budget/shared';
import { db } from '../db/client.js';
import { category, transaction } from '../db/schema.js';
import { bulkCategorize } from './bulk.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = typeof transaction.$inferSelect;

function toDto(r: Row): TransactionDto {
  return {
    id: r.id,
    accountId: r.accountId,
    postedOn: r.postedOn,
    transactionDate: r.transactionDate,
    amountCents: r.amountCents.toString(),
    payee: r.payeeDisplay ?? r.payeeRaw,
    payeeRaw: r.payeeRaw,
    payeeDisplay: r.payeeDisplay,
    memoRaw: r.memoRaw,
    bankReference: r.bankReference,
    categoryId: r.categoryId,
    isTransfer: r.isTransfer,
    cleared: r.cleared,
    manuallyEdited: r.manuallyEdited,
    notes: r.notes,
    suggestedCategory: r.suggestedCategory,
  };
}

/** First day of `month` (YYYY-MM) and of the following month, as ISO dates. */
function monthBounds(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return [`${month}-01`, `${next}-01`];
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Must be registered inside the guarded scope: relies on req.user. */
export const transactionRoutes: FastifyPluginAsync = async (app) => {
  app.get('/transactions', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = ListTransactionsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid query', issues: parsed.error.issues });
    }
    const { accountId, month, categoryId, q, limit, offset } = parsed.data;
    const conds = [eq(transaction.householdId, householdId)];
    if (accountId) conds.push(eq(transaction.accountId, accountId));
    if (categoryId) conds.push(eq(transaction.categoryId, categoryId));
    if (month) {
      const [from, to] = monthBounds(month);
      conds.push(gte(transaction.postedOn, from), lt(transaction.postedOn, to));
    }
    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      conds.push(or(ilike(transaction.payeeRaw, pattern), ilike(transaction.payeeDisplay, pattern))!);
    }
    const where = and(...conds);
    const [rows, [totals]] = await Promise.all([
      db
        .select()
        .from(transaction)
        .where(where)
        .orderBy(desc(transaction.postedOn), asc(transaction.id))
        .limit(limit)
        .offset(offset),
      db.select({ total: count() }).from(transaction).where(where),
    ]);
    // The body stays a plain array; the filtered total (ignoring limit/offset) lets clients page.
    reply.header('x-total-count', String(totals?.total ?? 0));
    return rows.map(toDto);
  });

  app.patch<{ Params: { id: string } }>('/transactions/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const parsed = UpdateTransactionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const input = parsed.data;

    const [existing] = await db
      .select({ id: transaction.id, transferPairId: transaction.transferPairId })
      .from(transaction)
      .where(and(eq(transaction.id, id), eq(transaction.householdId, householdId)))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: 'not found' });
    if (existing.transferPairId !== null && input.isTransfer === false) {
      return reply.code(409).send({ error: 'transfer is paired; unpair it first' });
    }

    if (input.categoryId) {
      const [cat] = await db
        .select({ id: category.id })
        .from(category)
        .where(and(eq(category.id, input.categoryId), eq(category.householdId, householdId)))
        .limit(1);
      if (!cat) return reply.code(404).send({ error: 'category not found' });
    }

    const [row] = await db
      .update(transaction)
      .set({ ...input, manuallyEdited: true })
      .where(and(eq(transaction.id, id), eq(transaction.householdId, householdId)))
      .returning();
    if (!row) return reply.code(404).send({ error: 'not found' });
    return toDto(row);
  });

  app.post('/transactions/bulk-categorize', async (req, reply) => {
    const parsed = BulkCategorizeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const result = await bulkCategorize(
      req.user!.householdId,
      parsed.data.transactionIds,
      parsed.data.categoryId,
    );
    if (!result.ok) return reply.code(404).send({ error: result.error });
    return { updated: result.updated };
  });
};
