import type { FastifyPluginAsync } from 'fastify';
import { monthQuerySchema, yearQuerySchema } from '@budget/shared';
import { monthlySummary, yearlySummary, type MonthlySummary } from './queries.js';

function serialize(s: MonthlySummary) {
  return {
    month: s.month,
    incomeCents: s.incomeCents.toString(),
    spendingCents: s.spendingCents.toString(),
    netCents: s.netCents.toString(),
    bySubcategory: s.bySubcategory.map((r) => ({ ...r, netCents: r.netCents.toString() })),
  };
}

/** Must be registered inside the guarded scope: relies on req.user. */
export const reportRoutes: FastifyPluginAsync = async (app) => {
  app.get('/reports/monthly', async (req, reply) => {
    const parsed = monthQuerySchema.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid month' });
    return serialize(await monthlySummary(req.user!.householdId, parsed.data.month));
  });

  app.get('/reports/yearly', async (req, reply) => {
    const parsed = yearQuerySchema.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid year' });
    const months = await yearlySummary(req.user!.householdId, Number(parsed.data.year));
    return months.map(serialize);
  });
};
