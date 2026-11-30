import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { category, categoryGroup } from '../db/schema.js';

type Executor = Pick<typeof db, 'select' | 'insert'>;

const SEED = [
  {
    name: 'Income',
    categories: [
      { name: 'Paycheck', kind: 'income' },
      { name: 'Family Income', kind: 'income' },
    ],
  },
  { name: 'Kids', categories: [{ name: "Sam's School", kind: 'expense' }] },
  { name: 'Fees & Interest', categories: [{ name: 'Interest & Fees', kind: 'expense' }] },
] as const;

/** Seeds default groups/categories only when the household has no groups. */
export async function seedCategories(householdId: string, ex: Executor = db): Promise<void> {
  const [{ n }] = await ex
    .select({ n: sql<number>`count(*)::int` })
    .from(categoryGroup)
    .where(eq(categoryGroup.householdId, householdId));
  if (n > 0) return;

  for (const [gi, g] of SEED.entries()) {
    const [row] = await ex
      .insert(categoryGroup)
      .values({ householdId, name: g.name, sortOrder: gi })
      .returning({ id: categoryGroup.id });
    await ex.insert(category).values(
      g.categories.map((c, ci) => ({
        householdId,
        groupId: row!.id,
        name: c.name,
        kind: c.kind,
        sortOrder: ci,
      })),
    );
  }
}
