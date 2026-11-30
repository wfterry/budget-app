'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, Table } from '@heroui/react';
import { Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { flattenCategories, type CategoryGroup } from '../lib/categories';
import { centsToDollars, dollarsToDigitCents, formatCents } from '../lib/money';
import type { Summary } from '../components/charts/types';
import { ErrorAlert, Field, PageHeader, Panel } from '../components/ui';

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

type Tree = (Omit<CategoryGroup, 'categories'> & {
  categories: (CategoryGroup['categories'][number] & { kind?: string })[];
})[];

export function Budgets() {
  const [month, setMonth] = useState(currentMonth);
  const [rows, setRows] = useState<{ id: string; label: string }[]>([]);
  const [saved, setSaved] = useState<Record<string, string>>({}); // categoryId -> cents
  const [actuals, setActuals] = useState<Record<string, string>>({});
  const [inputs, setInputs] = useState<Record<string, string>>({}); // categoryId -> dollars text
  const [lookback, setLookback] = useState('3');
  const [endMonth, setEndMonth] = useState(currentMonth);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    setError(null);
    try {
      const [tree, budgets, summary] = await Promise.all([
        api.get<Tree>('/categories'),
        api.get<{ categoryId: string; budgetedCents: string }[]>(`/budgets?month=${month}`),
        api.get<Summary>(`/reports/monthly?month=${month}`),
      ]);
      const expenseIds = new Set(tree.flatMap((g) => g.categories.filter((c) => c.kind !== 'income').map((c) => c.id)));
      setRows(flattenCategories(tree).filter((r) => expenseIds.has(r.id)));
      const b: Record<string, string> = {};
      for (const x of budgets) b[x.categoryId] = x.budgetedCents;
      setSaved(b);
      setInputs(Object.fromEntries(Object.entries(b).map(([id, c]) => [id, centsToDollars(c)])));
      const a: Record<string, string> = {};
      for (const l of summary.bySubcategory) if (l.kind === 'expense' && l.categoryId) a[l.categoryId] = l.netCents;
      setActuals(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  async function suggest() {
    setError(null);
    const n = Number(lookback);
    if (!/^\d+$/.test(lookback) || n < 1 || n > 12) {
      setError('Lookback must be a whole number from 1 to 12');
      return;
    }
    try {
      const out = await api.post<{ categoryId: string; suggestedCents: string }[]>('/budgets/suggest', {
        lookbackMonths: n,
        endMonth,
      });
      setInputs((cur) => {
        const next = { ...cur };
        for (const s of out) next[s.categoryId] = centsToDollars(s.suggestedCents);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suggestion failed');
    }
  }

  async function save() {
    setError(null);
    const changes: { id: string; cents: string }[] = [];
    for (const r of rows) {
      const text = (inputs[r.id] ?? '').trim();
      const before = saved[r.id] !== undefined ? centsToDollars(saved[r.id]!) : '';
      if (text === before) continue;
      if (text === '') continue; // clearing a budget is not supported by the API
      const cents = dollarsToDigitCents(text);
      if (cents === undefined) {
        setError(`Invalid amount for ${r.label}: enter dollars as digits, e.g. 200 or 200.50`);
        return;
      }
      if (saved[r.id] !== cents) changes.push({ id: r.id, cents });
    }
    setBusy(true);
    try {
      for (const c of changes) await api.put(`/budgets/${month}/${c.id}`, { budgetedCents: c.cents });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Budgets"
        actions={<Field label="Month" type="month" value={month} onChange={setMonth} className="w-44" variant="primary" />}
      />
      <ErrorAlert message={error} />

      <Panel title="Suggest from history">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Lookback months" type="number" min={1} max={12} value={lookback} onChange={setLookback} className="w-40" />
          <Field label="End month" type="month" value={endMonth} onChange={setEndMonth} className="w-44" />
          <Button variant="secondary" onPress={() => void suggest()}>
            <Sparkles className="size-4" />
            Suggest from history
          </Button>
        </div>
      </Panel>

      <Panel
        title={`Budget for ${month}`}
        actions={
          <Button isDisabled={busy} isPending={busy} onPress={() => void save()}>
            Save budget
          </Button>
        }
      >
        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label="Budget by category" className="min-w-[640px]">
              <Table.Header>
                <Table.Column isRowHeader>Category</Table.Column>
                <Table.Column>Budgeted</Table.Column>
                <Table.Column className="text-right">Actual</Table.Column>
                <Table.Column className="text-right">Remaining</Table.Column>
              </Table.Header>
              <Table.Body>
                {rows.map((r) => {
                  const budget = saved[r.id];
                  const actual = actuals[r.id] ?? '0';
                  const remaining = budget === undefined ? null : BigInt(budget) - BigInt(actual);
                  const over = remaining !== null && remaining < 0n;
                  return (
                    <Table.Row key={r.id} id={r.id} className={over ? 'over' : undefined}>
                      <Table.Cell>{r.label}</Table.Cell>
                      <Table.Cell>
                        <Field
                          hideLabel
                          label={`Budget for ${r.label}`}
                          inputMode="decimal"
                          value={inputs[r.id] ?? ''}
                          placeholder="—"
                          onChange={(v) => setInputs((cur) => ({ ...cur, [r.id]: v }))}
                          className="w-32"
                        />
                      </Table.Cell>
                      <Table.Cell className="text-right tabular-nums">{formatCents(actual)}</Table.Cell>
                      <Table.Cell className={`text-right tabular-nums ${over ? 'text-danger' : ''}`}>
                        <span className="inline-flex items-center gap-2">
                          {remaining === null ? '—' : formatCents(remaining.toString())}
                          {over && (
                            <Chip size="sm" color="danger">
                              Over
                            </Chip>
                          )}
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </Panel>
    </div>
  );
}
