import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { formatCents } from '../lib/money';
import { flattenCategories, type CategoryGroup } from '../lib/categories';

interface AccountRow {
  id: string;
  name: string;
  archived: boolean;
}
interface TxRow {
  id: string;
  accountId: string;
  postedOn: string;
  amountCents: string;
  payee: string;
  categoryId: string | null;
  isTransfer: boolean;
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function Transactions() {
  const [month, setMonth] = useState(currentMonth());
  const [accountId, setAccountId] = useState('');
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<{ id: string; label: string }[]>([]);
  const [rows, setRows] = useState<TxRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<AccountRow[]>('/accounts').then(setAccounts).catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'));
    api
      .get<CategoryGroup[]>('/categories')
      .then((g) => setCategories(flattenCategories(g)))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'));
  }, []);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) params.set('month', month);
    if (accountId) params.set('accountId', accountId);
    try {
      setRows(await api.get<TxRow[]>(`/transactions?${params.toString()}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, [month, accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setCategory(id: string, categoryId: string | null) {
    setError(null);
    try {
      await api.patch(`/transactions/${id}`, { categoryId });
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, categoryId } : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  return (
    <main>
      <h1>Transactions</h1>
      {error && <p role="alert">{error}</p>}
      <label>
        Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <label>
        Account{' '}
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Payee</th>
            <th>Amount</th>
            <th>Category</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.postedOn}</td>
              <td>{r.payee}</td>
              <td>{formatCents(r.amountCents)}</td>
              <td>
                <select
                  aria-label={`Category for ${r.payee}`}
                  value={r.categoryId ?? ''}
                  onChange={(e) => void setCategory(r.id, e.target.value || null)}
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
