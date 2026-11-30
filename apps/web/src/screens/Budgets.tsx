import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { flattenCategories, type CategoryGroup } from '../lib/categories';
import { centsToDollars, dollarsToDigitCents, formatCents } from '../lib/money';
import type { Summary } from '../components/charts/types';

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
    <main>
      <h1>Budgets</h1>
      <label>
        Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <fieldset>
        <legend>Suggest from history</legend>
        <label>
          Lookback months{' '}
          <input type="number" min={1} max={12} value={lookback} onChange={(e) => setLookback(e.target.value)} />
        </label>{' '}
        <label>
          End month <input type="month" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} />
        </label>{' '}
        <button type="button" onClick={() => void suggest()}>
          Suggest from history
        </button>
      </fieldset>
      <table>
        <thead>
          <tr>
            <th>Category</th>
            <th>Budgeted</th>
            <th>Actual</th>
            <th>Remaining</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const budget = saved[r.id];
            const actual = actuals[r.id] ?? '0';
            const remaining = budget === undefined ? null : BigInt(budget) - BigInt(actual);
            const over = remaining !== null && remaining < 0n;
            return (
              <tr key={r.id} className={over ? 'over' : undefined}>
                <td>{r.label}</td>
                <td>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`Budget for ${r.label}`}
                    value={inputs[r.id] ?? ''}
                    placeholder="—"
                    onChange={(e) => setInputs((cur) => ({ ...cur, [r.id]: e.target.value }))}
                  />
                </td>
                <td>{formatCents(actual)}</td>
                <td>
                  {remaining === null ? '—' : formatCents(remaining.toString())}
                  {over && <strong> Over</strong>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" disabled={busy} onClick={() => void save()}>
        Save budget
      </button>
    </main>
  );
}
