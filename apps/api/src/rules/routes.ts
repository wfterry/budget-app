import type { FastifyPluginAsync } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import { RuleSchema, UpdateRuleSchema, type RuleDto, type RuleInput } from '@budget/shared';
import { db } from '../db/client.js';
import { account, category, payeeRule, transaction } from '../db/schema.js';
import { applyRules, rerunRules, ruleMatches, type PayeeRule } from './engine.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toDto(r: PayeeRule): RuleDto {
  return {
    id: r.id,
    accountId: r.accountId,
    matchText: r.matchText,
    matchType: r.matchType as RuleDto['matchType'],
    amountMinCents: r.amountMinCents === null ? null : r.amountMinCents.toString(),
    amountMaxCents: r.amountMaxCents === null ? null : r.amountMaxCents.toString(),
    renameTo: r.renameTo,
    setsCategoryId: r.setsCategoryId,
    setsTransfer: r.setsTransfer,
    priority: r.priority,
    enabled: r.enabled,
  };
}

function validRegex(p: string): boolean {
  try {
    new RegExp(p, 'i');
    return true;
  } catch {
    return false;
  }
}

/** Returns an error message, or null when references are valid for the household. */
async function checkRefs(
  householdId: string,
  v: { accountId?: string | null; setsCategoryId?: string | null },
): Promise<string | null> {
  if (v.setsCategoryId) {
    const [c] = await db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.id, v.setsCategoryId), eq(category.householdId, householdId)));
    if (!c) return 'category not found';
  }
  if (v.accountId) {
    const [a] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.id, v.accountId), eq(account.householdId, householdId)));
    if (!a) return 'account not found';
  }
  return null;
}

const big = (s: string | null | undefined) => (s === null || s === undefined ? null : BigInt(s));

/** Must be registered inside the guarded scope: relies on req.user. */
export const ruleRoutes: FastifyPluginAsync = async (app) => {
  app.get('/rules', async (req) => {
    const rows = await db
      .select()
      .from(payeeRule)
      .where(eq(payeeRule.householdId, req.user!.householdId))
      .orderBy(asc(payeeRule.priority), asc(payeeRule.id));
    return rows.map(toDto);
  });

  app.post('/rules', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = RuleSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    const d = parsed.data;
    if (d.matchType === 'regex' && !validRegex(d.matchText)) {
      return reply.code(400).send({ error: 'invalid regex' });
    }
    const refErr = await checkRefs(householdId, d);
    if (refErr) return reply.code(400).send({ error: refErr });
    const [row] = await db
      .insert(payeeRule)
      .values({
        householdId,
        accountId: d.accountId ?? null,
        matchText: d.matchText,
        matchType: d.matchType,
        amountMinCents: big(d.amountMinCents),
        amountMaxCents: big(d.amountMaxCents),
        renameTo: d.renameTo ?? null,
        setsCategoryId: d.setsCategoryId ?? null,
        setsTransfer: d.setsTransfer ?? null,
        priority: d.priority,
        enabled: d.enabled,
      })
      .returning();
    return reply.code(201).send(toDto(row!));
  });

  app.patch<{ Params: { id: string } }>('/rules/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const parsed = UpdateRuleSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    const d = parsed.data;
    const [existing] = await db
      .select()
      .from(payeeRule)
      .where(and(eq(payeeRule.id, id), eq(payeeRule.householdId, householdId)));
    if (!existing) return reply.code(404).send({ error: 'not found' });

    const matchType = d.matchType ?? existing.matchType;
    const matchText = d.matchText ?? existing.matchText;
    if (matchType === 'regex' && !validRegex(matchText)) {
      return reply.code(400).send({ error: 'invalid regex' });
    }
    const refErr = await checkRefs(householdId, d);
    if (refErr) return reply.code(400).send({ error: refErr });

    const set: Partial<typeof payeeRule.$inferInsert> = {};
    if (d.accountId !== undefined) set.accountId = d.accountId;
    if (d.matchText !== undefined) set.matchText = d.matchText;
    if (d.matchType !== undefined) set.matchType = d.matchType;
    if (d.amountMinCents !== undefined) set.amountMinCents = big(d.amountMinCents);
    if (d.amountMaxCents !== undefined) set.amountMaxCents = big(d.amountMaxCents);
    if (d.renameTo !== undefined) set.renameTo = d.renameTo;
    if (d.setsCategoryId !== undefined) set.setsCategoryId = d.setsCategoryId;
    if (d.setsTransfer !== undefined) set.setsTransfer = d.setsTransfer;
    if (d.priority !== undefined) set.priority = d.priority;
    if (d.enabled !== undefined) set.enabled = d.enabled;
    if (Object.keys(set).length === 0) return toDto(existing);
    const [row] = await db
      .update(payeeRule)
      .set(set)
      .where(and(eq(payeeRule.id, id), eq(payeeRule.householdId, householdId)))
      .returning();
    return toDto(row!);
  });

  app.delete<{ Params: { id: string } }>('/rules/:id', async (req, reply) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const deleted = await db
      .delete(payeeRule)
      .where(and(eq(payeeRule.id, id), eq(payeeRule.householdId, req.user!.householdId)))
      .returning({ id: payeeRule.id });
    if (deleted.length === 0) return reply.code(404).send({ error: 'not found' });
    await rerunRules(req.user!.householdId, { dryRun: false, includeManual: false });
    return { ok: true };
  });

  app.post('/rules/preview', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = RuleSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    const d: RuleInput = parsed.data;
    if (d.matchType === 'regex' && !validRegex(d.matchText)) {
      return reply.code(400).send({ error: 'invalid regex' });
    }
    const refErr = await checkRefs(householdId, d);
    if (refErr) return reply.code(400).send({ error: refErr });

    const draft: PayeeRule = {
      id: '00000000-0000-0000-0000-000000000000',
      householdId,
      accountId: d.accountId ?? null,
      matchText: d.matchText,
      matchType: d.matchType,
      amountMinCents: big(d.amountMinCents),
      amountMaxCents: big(d.amountMaxCents),
      renameTo: d.renameTo ?? null,
      setsCategoryId: d.setsCategoryId ?? null,
      setsTransfer: d.setsTransfer ?? null,
      priority: d.priority,
      enabled: true,
    };
    const rows = await db
      .select()
      .from(transaction)
      .where(and(eq(transaction.householdId, householdId), eq(transaction.manuallyEdited, false)));
    let changed = 0;
    for (const row of rows) {
      if (!ruleMatches(draft, row)) continue;
      const p = applyRules(row, [draft]);
      if (
        (p.payeeDisplay !== undefined && p.payeeDisplay !== row.payeeDisplay) ||
        (p.categoryId !== undefined && p.categoryId !== row.categoryId) ||
        (p.isTransfer !== undefined && row.transferPairId === null && p.isTransfer !== row.isTransfer)
      ) {
        changed += 1;
      }
    }
    return { changed };
  });

  app.post('/rules/apply', async (req) => {
    return rerunRules(req.user!.householdId, { dryRun: false, includeManual: false });
  });
};
