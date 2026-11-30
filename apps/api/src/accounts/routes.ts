import type { FastifyPluginAsync } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import { CreateAccountSchema, UpdateAccountSchema } from '@budget/shared';
import { db } from '../db/client.js';
import { account, importProfile, institution } from '../db/schema.js';

const accountColumns = {
  id: account.id,
  name: account.name,
  type: account.type,
  last4: account.last4,
  isBudgetAccount: account.isBudgetAccount,
  archived: account.archived,
  institutionId: account.institutionId,
  institutionName: institution.name,
  importProfileKey: importProfile.key,
};

async function loadAccount(householdId: string, id: string) {
  const [row] = await db
    .select(accountColumns)
    .from(account)
    .innerJoin(institution, eq(institution.id, account.institutionId))
    .innerJoin(importProfile, eq(importProfile.id, account.importProfileId))
    .where(and(eq(account.id, id), eq(account.householdId, householdId)))
    .limit(1);
  return row;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Must be registered inside the guarded scope: relies on req.user. */
export const accountRoutes: FastifyPluginAsync = async (app) => {
  app.get('/accounts', async (req) => {
    const householdId = req.user!.householdId;
    return db
      .select(accountColumns)
      .from(account)
      .innerJoin(institution, eq(institution.id, account.institutionId))
      .innerJoin(importProfile, eq(importProfile.id, account.importProfileId))
      .where(eq(account.householdId, householdId))
      .orderBy(asc(account.name));
  });

  app.post('/accounts', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = CreateAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const input = parsed.data;

    const [profile] = await db
      .select({ id: importProfile.id })
      .from(importProfile)
      .where(eq(importProfile.key, input.importProfileKey))
      .limit(1);
    if (!profile) {
      return reply.code(400).send({ error: 'unknown import profile' });
    }

    const id = await db.transaction(async (tx) => {
      await tx
        .insert(institution)
        .values({ householdId, name: input.institutionName })
        .onConflictDoNothing({ target: [institution.householdId, institution.name] });
      const [inst] = await tx
        .select({ id: institution.id })
        .from(institution)
        .where(and(eq(institution.householdId, householdId), eq(institution.name, input.institutionName)))
        .limit(1);
      const [created] = await tx
        .insert(account)
        .values({
          householdId,
          institutionId: inst!.id,
          importProfileId: profile.id,
          name: input.name,
          type: input.type,
          last4: input.last4 ?? null,
          isBudgetAccount: input.isBudgetAccount,
        })
        .returning({ id: account.id });
      return created!.id;
    });

    return reply.code(201).send(await loadAccount(householdId, id));
  });

  app.patch<{ Params: { id: string } }>('/accounts/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const parsed = UpdateAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const input = parsed.data;

    const set: Partial<typeof account.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.archived !== undefined) set.archived = input.archived;
    if (input.isBudgetAccount !== undefined) set.isBudgetAccount = input.isBudgetAccount;
    if (input.importProfileKey !== undefined) {
      const [profile] = await db
        .select({ id: importProfile.id })
        .from(importProfile)
        .where(eq(importProfile.key, input.importProfileKey))
        .limit(1);
      if (!profile) return reply.code(400).send({ error: 'unknown import profile' });
      set.importProfileId = profile.id;
    }

    if (Object.keys(set).length > 0) {
      const updated = await db
        .update(account)
        .set(set)
        .where(and(eq(account.id, id), eq(account.householdId, householdId)))
        .returning({ id: account.id });
      if (updated.length === 0) return reply.code(404).send({ error: 'not found' });
    }
    const row = await loadAccount(householdId, id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    return row;
  });
};
