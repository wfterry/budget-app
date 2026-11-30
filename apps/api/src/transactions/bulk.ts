import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/client.js';
import { category, transaction } from '../db/schema.js';

export type BulkResult =
  | { ok: true; updated: number }
  | { ok: false; error: 'not found' | 'category not found' };

/**
 * Sets category and manually_edited on every listed transaction in one DB
 * transaction. All ids (and the category) are validated first; any failure
 * leaves every row unchanged.
 */
export async function bulkCategorize(
  householdId: string,
  transactionIds: string[],
  categoryId: string | null,
): Promise<BulkResult> {
  const ids = [...new Set(transactionIds)];
  return db.transaction(async (tx) => {
    if (categoryId) {
      const [cat] = await tx
        .select({ id: category.id })
        .from(category)
        .where(and(eq(category.id, categoryId), eq(category.householdId, householdId)))
        .limit(1);
      if (!cat) return { ok: false, error: 'category not found' } as const;
    }
    const owned = await tx
      .select({ id: transaction.id })
      .from(transaction)
      .where(and(inArray(transaction.id, ids), eq(transaction.householdId, householdId)))
      .for('update');
    if (owned.length !== ids.length) return { ok: false, error: 'not found' } as const;

    const rows = await tx
      .update(transaction)
      .set({ categoryId, manuallyEdited: true })
      .where(and(inArray(transaction.id, ids), eq(transaction.householdId, householdId)))
      .returning({ id: transaction.id });
    return { ok: true, updated: rows.length } as const;
  });
}
