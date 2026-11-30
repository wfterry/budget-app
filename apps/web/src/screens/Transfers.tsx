import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { formatCents } from '../lib/money';

interface Suggestion {
  id: string;
  daysApart: number;
  outPayee: string;
  outAmountCents: string;
  outPostedOn: string;
  inPayee: string;
  inAmountCents: string;
  inPostedOn: string;
}

interface Unmatched {
  id: string;
  accountId: string;
  postedOn: string;
  payee: string;
  amountCents: string;
}

export function Transfers() {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [unmatched, setUnmatched] = useState<Unmatched[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ suggestions: Suggestion[]; unmatched: Unmatched[] }>('/transfers/suggestions');
      setSuggestions(data.suggestions);
      setUnmatched(data.unmatched);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, action: 'confirm' | 'reject') {
    setBusy((b) => new Set(b).add(id));
    setError(null);
    let failure: string | null = null;
    try {
      await api.post(`/transfers/${id}/${action}`, {});
    } catch (err) {
      failure = err instanceof Error ? err.message : 'Update failed';
    }
    await load();
    if (failure) setError(failure);
    setBusy((b) => {
      const n = new Set(b);
      n.delete(id);
      return n;
    });
  }

  return (
    <main>
      <h1>Transfers</h1>
      {error && <p role="alert">{error}</p>}
      <h2>Suggested pairs</h2>
      {suggestions.length === 0 ? (
        <p>No suggestions.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Out</th>
              <th>Amount</th>
              <th>In</th>
              <th>Amount</th>
              <th>Days apart</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {suggestions.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.outPostedOn} {s.outPayee}
                </td>
                <td>{formatCents(s.outAmountCents)}</td>
                <td>
                  {s.inPostedOn} {s.inPayee}
                </td>
                <td>{formatCents(s.inAmountCents)}</td>
                <td>{s.daysApart}</td>
                <td>
                  <button type="button" disabled={busy.has(s.id)} onClick={() => void decide(s.id, 'confirm')}>
                    Confirm
                  </button>{' '}
                  <button type="button" disabled={busy.has(s.id)} onClick={() => void decide(s.id, 'reject')}>
                    Reject
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Unmatched transfers</h2>
      {unmatched.length === 0 ? (
        <p>None.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Payee</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {unmatched.map((u) => (
              <tr key={u.id}>
                <td>{u.postedOn}</td>
                <td>{u.payee}</td>
                <td>{formatCents(u.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
