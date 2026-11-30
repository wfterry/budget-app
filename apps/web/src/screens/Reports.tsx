import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { GroupDonut } from '../components/charts/GroupDonut';
import { MonthlyTrend } from '../components/charts/MonthlyTrend';
import { SpendingBar } from '../components/charts/SpendingBar';
import type { Summary } from '../components/charts/types';
import { formatCents } from '../lib/money';

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function Tile({ label, cents }: { label: string; cents: string }) {
  return (
    <div className="report-tile">
      <span>{label}</span>
      <strong>{formatCents(cents)}</strong>
    </div>
  );
}

function MonthlyView() {
  const [month, setMonth] = useState(currentMonth);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    let live = true;
    setError(null);
    api
      .get<Summary>(`/reports/monthly?month=${month}`)
      .then((s) => live && setSummary(s))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Failed to load'));
    return () => {
      live = false;
    };
  }, [month]);

  return (
    <section>
      <label>
        Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      {summary && (
        <>
          <div className="report-tiles">
            <Tile label="Income" cents={summary.incomeCents} />
            <Tile label="Spending" cents={summary.spendingCents} />
            <Tile label="Net" cents={summary.netCents} />
          </div>
          <h3>Spending by subcategory</h3>
          <SpendingBar lines={summary.bySubcategory} />
          <h3>Spending by group</h3>
          <GroupDonut lines={summary.bySubcategory} />
        </>
      )}
    </section>
  );
}

function YearlyView() {
  const [year, setYear] = useState(String(now.getFullYear()));
  const [months, setMonths] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!/^\d{4}$/.test(year)) return;
    let live = true;
    setError(null);
    api
      .get<Summary[]>(`/reports/yearly?year=${year}`)
      .then((m) => live && setMonths(m))
      .catch((err) => live && setError(err instanceof Error ? err.message : 'Failed to load'));
    return () => {
      live = false;
    };
  }, [year]);

  return (
    <section>
      <label>
        Year{' '}
        <input type="number" min={1970} max={9999} value={year} onChange={(e) => setYear(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      {months && <MonthlyTrend months={months} />}
    </section>
  );
}

export function Reports() {
  const [tab, setTab] = useState<'monthly' | 'yearly'>('monthly');
  return (
    <main>
      <h1>Reports</h1>
      <div role="tablist">
        <button role="tab" aria-selected={tab === 'monthly'} onClick={() => setTab('monthly')}>
          Monthly
        </button>{' '}
        <button role="tab" aria-selected={tab === 'yearly'} onClick={() => setTab('yearly')}>
          Yearly
        </button>
      </div>
      {tab === 'monthly' ? <MonthlyView /> : <YearlyView />}
    </main>
  );
}
