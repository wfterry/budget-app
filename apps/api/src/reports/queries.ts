import { sql } from 'drizzle-orm';
import type { MonthlySummary, SubcategorySummary } from '@budget/shared';
import { db } from '../db/client.js';

export type { MonthlySummary };

type Row = {
  category_id: string | null;
  group_name: string | null;
  name: string | null;
  kind: 'income' | 'expense' | null;
  total: string;
};

function nextMonthStart(year: number, month: number): string {
  const y = month === 12 ? year + 1 : year;
  const m = month === 12 ? 1 : month + 1;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
}

/** month is YYYY-MM (validated by the caller). */
export async function monthlySummary(householdId: string, month: string): Promise<MonthlySummary> {
  const [ys, ms] = month.split('-');
  const start = `${ys}-${ms}-01`;
  const end = nextMonthStart(Number(ys), Number(ms));

  const res = await db.execute(sql`
    select c.id as category_id, g.name as group_name, c.name as name, c.kind as kind,
           sum(t.amount_cents)::text as total
    from "transaction" t
    left join category c on c.id = t.category_id
    left join category_group g on g.id = c.group_id
    where t.household_id = ${householdId}
      and t.is_transfer = false
      and t.posted_on >= ${start}::date
      and t.posted_on < ${end}::date
    group by c.id, g.name, c.name, c.kind`);

  let income = 0n;
  let spending = 0n;
  const by: SubcategorySummary[] = [];
  for (const r of res.rows as Row[]) {
    const sum = BigInt(r.total);
    if (r.category_id === null) {
      spending += -sum;
      by.push({ categoryId: 'uncategorized', group: 'Uncategorized', name: 'Uncategorized', kind: 'expense', netCents: -sum });
    } else if (r.kind === 'income') {
      income += sum;
      by.push({ categoryId: r.category_id, group: r.group_name!, name: r.name!, kind: 'income', netCents: sum });
    } else {
      spending += -sum;
      by.push({ categoryId: r.category_id, group: r.group_name!, name: r.name!, kind: 'expense', netCents: -sum });
    }
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  by.sort((a, b) => cmp(a.group, b.group) || cmp(a.name, b.name));

  return { month, incomeCents: income, spendingCents: spending, netCents: income - spending, bySubcategory: by };
}

export async function yearlySummary(householdId: string, year: number): Promise<MonthlySummary[]> {
  const months = Array.from({ length: 12 }, (_, i) => `${String(year).padStart(4, '0')}-${String(i + 1).padStart(2, '0')}`);
  return Promise.all(months.map((m) => monthlySummary(householdId, m)));
}
