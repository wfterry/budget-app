import type { FastifyPluginAsync } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import {
  CreateCategorySchema,
  CreateGroupSchema,
  UpdateCategorySchema,
  UpdateGroupSchema,
} from '@budget/shared';
import { db } from '../db/client.js';
import { category, categoryGroup } from '../db/schema.js';
import { categoryInUse } from './usage.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(err: unknown): boolean {
  // drizzle wraps the pg error; the code may be on err or err.cause.
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === UNIQUE_VIOLATION || e?.cause?.code === UNIQUE_VIOLATION;
}

const groupColumns = {
  id: categoryGroup.id,
  name: categoryGroup.name,
  sortOrder: categoryGroup.sortOrder,
  archived: categoryGroup.archived,
};

const categoryColumns = {
  id: category.id,
  groupId: category.groupId,
  name: category.name,
  kind: category.kind,
  sortOrder: category.sortOrder,
  archived: category.archived,
};

/** Must be registered inside the guarded scope: relies on req.user. */
export const categoryRoutes: FastifyPluginAsync = async (app) => {
  app.get('/categories', async (req) => {
    const householdId = req.user!.householdId;
    const groups = await db
      .select(groupColumns)
      .from(categoryGroup)
      .where(eq(categoryGroup.householdId, householdId))
      .orderBy(asc(categoryGroup.sortOrder), asc(categoryGroup.name));
    const cats = await db
      .select(categoryColumns)
      .from(category)
      .where(eq(category.householdId, householdId))
      .orderBy(asc(category.sortOrder), asc(category.name));
    return groups.map((g) => ({ ...g, categories: cats.filter((c) => c.groupId === g.id) }));
  });

  app.post('/categories/groups', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = CreateGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    try {
      const [row] = await db
        .insert(categoryGroup)
        .values({ householdId, name: parsed.data.name })
        .returning(groupColumns);
      return reply.code(201).send({ ...row, categories: [] });
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: 'group name already exists' });
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>('/categories/groups/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const parsed = UpdateGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const set = parsed.data;
    try {
      const rows =
        Object.keys(set).length === 0
          ? await db
              .select(groupColumns)
              .from(categoryGroup)
              .where(and(eq(categoryGroup.id, id), eq(categoryGroup.householdId, householdId)))
          : await db
              .update(categoryGroup)
              .set(set)
              .where(and(eq(categoryGroup.id, id), eq(categoryGroup.householdId, householdId)))
              .returning(groupColumns);
      if (rows.length === 0) return reply.code(404).send({ error: 'not found' });
      return rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: 'group name already exists' });
      throw err;
    }
  });

  app.post('/categories', async (req, reply) => {
    const householdId = req.user!.householdId;
    const parsed = CreateCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const input = parsed.data;
    const [group] = await db
      .select({ id: categoryGroup.id })
      .from(categoryGroup)
      .where(and(eq(categoryGroup.id, input.groupId), eq(categoryGroup.householdId, householdId)))
      .limit(1);
    if (!group) return reply.code(404).send({ error: 'group not found' });
    try {
      const [row] = await db
        .insert(category)
        .values({ householdId, groupId: input.groupId, name: input.name, kind: input.kind })
        .returning(categoryColumns);
      return reply.code(201).send(row);
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: 'category name already exists in group' });
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>('/categories/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const parsed = UpdateCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid body', issues: parsed.error.issues });
    }
    const set = parsed.data;
    try {
      const rows =
        Object.keys(set).length === 0
          ? await db
              .select(categoryColumns)
              .from(category)
              .where(and(eq(category.id, id), eq(category.householdId, householdId)))
          : await db
              .update(category)
              .set(set)
              .where(and(eq(category.id, id), eq(category.householdId, householdId)))
              .returning(categoryColumns);
      if (rows.length === 0) return reply.code(404).send({ error: 'not found' });
      return rows[0];
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: 'category name already exists in group' });
      throw err;
    }
  });

  app.delete<{ Params: { id: string } }>('/categories/:id', async (req, reply) => {
    const householdId = req.user!.householdId;
    const { id } = req.params;
    if (!UUID_RE.test(id)) return reply.code(404).send({ error: 'not found' });
    const [row] = await db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.id, id), eq(category.householdId, householdId)))
      .limit(1);
    if (!row) return reply.code(404).send({ error: 'not found' });
    if (await categoryInUse(householdId, id)) {
      return reply.code(409).send({ error: 'category has transactions; archive it instead' });
    }
    await db.delete(category).where(and(eq(category.id, id), eq(category.householdId, householdId)));
    return reply.code(204).send();
  });
};
