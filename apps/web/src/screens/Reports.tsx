'use client';

import { useEffect, useState } from 'react';
import { Card, Tabs } from '@heroui/react';
import { api } from '../api/client';
import { GroupDonut } from '../components/charts/GroupDonut';
import { MonthlyTrend } from '../components/charts/MonthlyTrend';
import { SpendingBar } from '../components/charts/SpendingBar';
import type { Summary } from '../components/charts/types';
import { formatCents } from '../lib/money';
import { ErrorAlert, Field, PageHeader, Panel } from '../components/ui';

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function Tile({ label, cents, tone }: { label: string; cents: string; tone?: 'success' | 'danger' | 'auto' }) {
  const negative = cents.startsWith('-');
  const color = tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : tone === 'auto' ? (negative ? 'text-danger' : 'text-success') : '';
  return (
    <Card className="report-tile">
      <Card.Content className="gap-1">
        <span className="text-sm text-muted">{label}</span>
        <strong className={`text-2xl font-semibold tabular-nums ${color}`}>{formatCents(cents)}</strong>
      </Card.Content>
    </Card>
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
    <section className="pt-4">
      <Field label="Month" type="month" value={month} onChange={setMonth} className="mb-4 w-44" variant="primary" />
      <ErrorAlert message={error} />
      {summary && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <Tile label="Income" cents={summary.incomeCents} tone="success" />
            <Tile label="Spending" cents={summary.spendingCents} />
            <Tile label="Net" cents={summary.netCents} tone="auto" />
          </div>
          <div className="grid gap-6 lg:grid-cols-5">
            <Panel title="Spending by subcategory" className="lg:col-span-3">
              <SpendingBar lines={summary.bySubcategory} />
            </Panel>
            <Panel title="Spending by group" className="lg:col-span-2">
              <GroupDonut lines={summary.bySubcategory} />
            </Panel>
          </div>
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
    <section className="pt-4">
      <Field label="Year" type="number" min={1970} max={9999} value={year} onChange={setYear} className="mb-4 w-32" variant="primary" />
      <ErrorAlert message={error} />
      {months && (
        <Panel title={`Spending and net, ${year}`}>
          <MonthlyTrend months={months} />
        </Panel>
      )}
    </section>
  );
}

export function Reports() {
  const [tab, setTab] = useState<'monthly' | 'yearly'>('monthly');
  return (
    <div>
      <PageHeader title="Reports" />
      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as 'monthly' | 'yearly')}>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Report period">
            <Tabs.Tab id="monthly">
              Monthly
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="yearly">
              Yearly
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="monthly">
          <MonthlyView />
        </Tabs.Panel>
        <Tabs.Panel id="yearly">
          <YearlyView />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
