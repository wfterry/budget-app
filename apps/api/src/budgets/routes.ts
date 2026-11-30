import type { FastifyPluginAsync } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import {
  SetBudgetSchema,
  SuggestBudgetsSchema,
  budgetMonthQuerySchema,
  budgetMonthSchema,
  type BudgetDto,
} from '@budget/shared';
import { db } from '../db/client.js';
import { budgetMonth, category } from '../db/schema.js';
import { suggestBudgets } from './service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Must be registered inside the guarded scope: relies on req.user. */
export const budgetRoutes: FastifyPluginAsync = async (app) => {
  app.get('/budgets', async (req, reply) => {
    const parsed = budgetMonthQuerySchema.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid month' });
    const rows = await db
      .select({ categoryId: budgetMonth.categoryId, budgetedCents: budgetMonth.budgetedCents })
      .from(budgetMonth)
      .where(and(eq(budgetMonth.householdId, req.user!.householdId), eq(budgetMonth.month, `${parsed.data.month}-01`)));
    const dto: BudgetDto[] = rows.map((r) => ({ categoryId: r.categoryId, budgetedCents: r.budgetedCents.toString() }));
    return dto;
  });

  app.put<{ Params: { month: string; categoryId: string } }>('/budgets/:month/:categoryId', async (req, reply) => {
    const { month, categoryId } = req.params;
    if (!budgetMonthSchema.safeParse(month).success) return reply.code(400).send({ error: 'invalid month' });
    if (!UUID_RE.test(categoryId)) return reply.code(404).send({ error: 'category not found' });
    const body = SetBudgetSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'invalid body', issues: body.error.issues });

    const householdId = req.user!.householdId;
    const [cat] = await db
      .select({ id: category.id, kind: category.kind })
      .from(category)
      .where(and(eq(category.id, categoryId), eq(category.householdId, householdId)));
    if (!cat) return reply.code(404).send({ error: 'category not found' });
    if (cat.kind !== 'expense') return reply.code(400).send({ error: 'budgets apply to expense categories' });

    const budgetedCents = BigInt(body.data.budgetedCents);
    // bigint range guard: bigint max is 9223372036854775807
    if (budgetedCents > 9223372036854775807n) return reply.code(400).send({ error: 'budgetedCents too large' });
    await db
      .insert(budgetMonth)
      .values({ householdId, month: `${month}-01`, categoryId, budgetedCents })
      .onConflictDoUpdate({
        target: [budgetMonth.householdId, budgetMonth.month, budgetMonth.categoryId],
        set: { budgetedCents: sql`excluded.budgeted_cents` },
      });
    const dto: BudgetDto = { categoryId, budgetedCents: budgetedCents.toString() };
    return dto;
  });

  app.post('/budgets/suggest', async (req, reply) => {
    const parsed = SuggestBudgetsSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    const res = await suggestBudgets(req.user!.householdId, parsed.data.lookbackMonths, parsed.data.endMonth);
    return res.map((r) => ({ categoryId: r.categoryId, suggestedCents: r.suggestedCents.toString() }));
  });
};
