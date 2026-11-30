import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';

function pad(y: number, m: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
}

/** [start, end) ISO dates covering `lookbackMonths` months ending with `endMonth` (YYYY-MM) inclusive. */
export function windowBounds(lookbackMonths: number, endMonth: string): [string, string] {
  const [y, m] = endMonth.split('-').map(Number) as [number, number];
  const endIdx = y * 12 + (m - 1) + 1; // exclusive end, as month index
  const startIdx = endIdx - lookbackMonths;
  const at = (idx: number) => pad(Math.floor(idx / 12), (idx % 12) + 1);
  return [at(startIdx), at(endIdx)];
}

/**
 * Average monthly spending per expense subcategory over the window, rounded to whole dollars.
 * Same spending definition as reports: transfers excluded, expense categories only, -SUM(amount).
 * Writes nothing.
 */
export async function suggestBudgets(
  householdId: string,
  lookbackMonths: number,
  endMonth: string,
): Promise<{ categoryId: string; suggestedCents: bigint }[]> {
  const [start, end] = windowBounds(lookbackMonths, endMonth);
  const res = await db.execute(sql`
    select c.id as category_id, (-sum(t.amount_cents))::text as total
    from "transaction" t
    join category c on c.id = t.category_id and c.household_id = t.household_id
    where t.household_id = ${householdId}
      and t.is_transfer = false
      and c.kind = 'expense'
      and t.posted_on >= ${start}::date
      and t.posted_on < ${end}::date
    group by c.id
    having sum(t.amount_cents) <> 0`);

  const out: { categoryId: string; suggestedCents: bigint }[] = [];
  for (const r of res.rows as { category_id: string; total: string }[]) {
    const avg = BigInt(r.total) / BigInt(lookbackMonths);
    const suggested = avg > 0n ? ((avg + 50n) / 100n) * 100n : 0n;
    if (suggested > 0n) out.push({ categoryId: r.category_id, suggestedCents: suggested });
  }
  out.sort((a, b) => (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0));
  return out;
}
