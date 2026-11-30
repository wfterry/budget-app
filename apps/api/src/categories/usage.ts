import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { budgetMonth, payeeRule, transaction } from '../db/schema.js';

/**
 * Whether a category is referenced by any of the household's transactions, payee rules or budgets.
 * Deleting a used category must be refused (409); the owner archives instead.
 */
export async function categoryInUse(householdId: string, categoryId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: transaction.id })
    .from(transaction)
    .where(and(eq(transaction.householdId, householdId), eq(transaction.categoryId, categoryId)))
    .limit(1);
  if (row !== undefined) return true;
  const [rule] = await db
    .select({ id: payeeRule.id })
    .from(payeeRule)
    .where(and(eq(payeeRule.householdId, householdId), eq(payeeRule.setsCategoryId, categoryId)))
    .limit(1);
  if (rule !== undefined) return true;
  const [budget] = await db
    .select({ id: budgetMonth.id })
    .from(budgetMonth)
    .where(and(eq(budgetMonth.householdId, householdId), eq(budgetMonth.categoryId, categoryId)))
    .limit(1);
  return budget !== undefined;
}
