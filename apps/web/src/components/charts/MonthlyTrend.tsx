import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCents } from '../../lib/money';
import { plotValue, type Summary, TOOLTIP_PROPS } from './types';

export function MonthlyTrend({ months }: { months: Summary[] }) {
  const data = months.map((m) => ({
    label: m.month.slice(5),
    spendingCents: m.spendingCents,
    netCents: m.netCents,
    spending: plotValue(m.spendingCents),
    net: plotValue(m.netCents),
  }));
  return (
    <div role="img" aria-label="Monthly spending and net" style={{ width: '100%', height: 360 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data}>
          <CartesianGrid stroke="var(--chart-grid)" />
          <XAxis dataKey="label" stroke="var(--chart-text)" tick={{ fill: 'var(--chart-text)' }} />
          <YAxis stroke="var(--chart-text)" tick={{ fill: 'var(--chart-text)' }} />
          <Tooltip {...TOOLTIP_PROPS}
            formatter={(_v, name, item) => {
              const p = item.payload as { spendingCents: string; netCents: string };
              return formatCents(name === 'Net' ? p.netCents : p.spendingCents);
            }}
          />
          <Legend />
          <Bar dataKey="spending" name="Spending" fill="var(--chart-2)" />
          <Line dataKey="net" name="Net" stroke="var(--chart-net)" strokeWidth={2} dot />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
