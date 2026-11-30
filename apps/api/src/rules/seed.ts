import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { category, categoryGroup, household, payeeRule } from '../db/schema.js';

type Executor = Pick<typeof db, 'select' | 'insert' | 'update'>;

interface SeedRule {
  match: string;
  rename?: string;
  transfer?: true;
  category?: { group: string; name: string };
}

/** Spec §10.5. Match texts are deliberately narrow (see Task 15 rulings). */
const SEED_RULES: SeedRule[] = [
  { match: 'Changed Changed', rename: 'Changed', transfer: true },
  { match: 'CHASE CREDIT CRD EPAY', transfer: true },
  { match: 'BANK OF AMERICA PAYMENT', transfer: true },
  { match: 'Acorns Invest Transfer', transfer: true },
  { match: 'Acorns Later Transfer', transfer: true },
  { match: 'Acorns Round-Ups Transfer', transfer: true },
  { match: 'Deposit from Acorns', transfer: true },
  // The Acorns subscription fee is real spending, not a transfer.
  { match: 'Subscription Acorns', category: { group: 'Fees & Interest', name: 'Interest & Fees' } },
  { match: 'Paycheck Percentage Transfer', transfer: true },
  { match: 'ACME CORP PAYROLL', category: { group: 'Income', name: 'Paycheck' } },
  { match: 'Zelle money received from PAT JONES', category: { group: 'Kids', name: "Sam's School" } },
  { match: 'Zelle money received from John Sample', category: { group: 'Income', name: 'Family Income' } },
  { match: 'Deposit from Household', transfer: true },
  { match: 'Deposit from Vacation', transfer: true },
  { match: 'Withdrawal to Jordan Checking', transfer: true },
  { match: 'INTEREST CHARGE', category: { group: 'Fees & Interest', name: 'Interest & Fees' } },
];

/**
 * Creates the design's initial rules once per household (marked by
 * `household.rules_seeded_at`), so owner edits and deletions are never undone.
 * A rule whose category target is missing is skipped with a warning; startup
 * never fails because of it.
 */
export async function seedInitialRules(householdId: string, ex: Executor = db): Promise<void> {
  const [hh] = await ex
    .select({ seededAt: household.rulesSeededAt })
    .from(household)
    .where(eq(household.id, householdId));
  if (!hh || hh.seededAt !== null) return;

  const markSeeded = () =>
    ex.update(household).set({ rulesSeededAt: new Date() }).where(eq(household.id, householdId));

  // Upgrade case: rules already exist from before the marker; never add to them.
  const [{ n }] = await ex
    .select({ n: sql<number>`count(*)::int` })
    .from(payeeRule)
    .where(eq(payeeRule.householdId, householdId));
  if (n > 0) {
    await markSeeded();
    return;
  }

  const cats = await ex
    .select({ id: category.id, name: category.name, group: categoryGroup.name })
    .from(category)
    .innerJoin(categoryGroup, eq(categoryGroup.id, category.groupId))
    .where(and(eq(category.householdId, householdId), eq(categoryGroup.householdId, householdId)));

  const values: (typeof payeeRule.$inferInsert)[] = [];
  for (const [i, r] of SEED_RULES.entries()) {
    let setsCategoryId: string | null = null;
    if (r.category) {
      const hit = cats.find((c) => c.group === r.category!.group && c.name === r.category!.name);
      if (!hit) {
        console.warn(
          `Skipping seed rule "${r.match}": category "${r.category.group} > ${r.category.name}" does not exist`,
        );
        continue;
      }
      setsCategoryId = hit.id;
    }
    values.push({
      householdId,
      accountId: null,
      matchText: r.match,
      matchType: 'contains',
      renameTo: r.rename ?? null,
      setsCategoryId,
      setsTransfer: r.transfer ?? null,
      priority: 100 + i,
      enabled: true,
    });
  }
  if (values.length > 0) await ex.insert(payeeRule).values(values);
  await markSeeded();
}
