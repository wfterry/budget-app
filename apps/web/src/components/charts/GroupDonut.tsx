import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatCents } from '../../lib/money';
import { plotValue, SERIES_COLORS, type SubcategoryLine, TOOLTIP_PROPS } from './types';

export interface GroupTotal {
  group: string;
  /** Positive spent amount as a decimal string of cents. */
  cents: string;
}

/** Sum expense lines per group using BigInt (first-seen group order). Amounts are returned as positive spend. */
export function groupExpenseTotals(lines: SubcategoryLine[]): GroupTotal[] {
  const sums = new Map<string, bigint>();
  for (const l of lines) {
    if (l.kind !== 'expense') continue;
    sums.set(l.group, (sums.get(l.group) ?? 0n) + BigInt(l.netCents));
  }
  return [...sums].map(([group, sum]) => ({ group, cents: (sum < 0n ? -sum : sum).toString() }));
}

export function GroupDonut({ lines }: { lines: SubcategoryLine[] }) {
  const totals = groupExpenseTotals(lines);
  if (totals.length === 0) return <p>No spending this month.</p>;
  const data = totals.map((t) => ({ ...t, value: plotValue(t.cents) }));
  return (
    <div>
      <div role="img" aria-label="Spending by group" style={{ width: '100%', height: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="group" innerRadius="55%" stroke="var(--chart-grid)">
              {data.map((d, i) => (
                <Cell key={d.group} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip {...TOOLTIP_PROPS} formatter={(_v, _n, item) => formatCents((item.payload as GroupTotal).cents)} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.group} className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
            <span className="flex-1">{d.group}</span>
            <span className="tabular-nums text-muted">{formatCents(d.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
