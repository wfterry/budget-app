import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCents } from '../../lib/money';
import { plotValue, type SubcategoryLine, TOOLTIP_PROPS } from './types';

/**
 * Tooltip text for an expense line: the signed net as-is. Spend is positive; a net refund keeps its
 * leading '-' so it is never shown as spend. (Bar height uses the absolute value.)
 */
export function spendingTooltip(cents: string): string {
  return formatCents(cents);
}

/** Expense lines by subcategory (including Uncategorized), in the order the API returns them. */
export function SpendingBar({ lines }: { lines: SubcategoryLine[] }) {
  const data = lines
    .filter((l) => l.kind === 'expense')
    .map((l) => ({ name: l.name, cents: l.netCents, spent: Math.abs(plotValue(l.netCents)) }));
  if (data.length === 0) return <p>No spending this month.</p>;
  return (
    <div role="img" aria-label="Spending by subcategory" style={{ width: '100%', height: 320 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid stroke="var(--chart-grid)" />
          <XAxis dataKey="name" stroke="var(--chart-text)" tick={{ fill: 'var(--chart-text)' }} />
          <YAxis stroke="var(--chart-text)" tick={{ fill: 'var(--chart-text)' }} />
          <Tooltip {...TOOLTIP_PROPS}
            formatter={(_v, _n, item) => spendingTooltip((item.payload as { cents: string }).cents)}
          />
          <Bar dataKey="spent" fill="var(--chart-1)" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
