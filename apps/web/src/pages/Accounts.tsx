import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ACCOUNT_TYPES } from '@budget/shared';
import { api } from '../api/client';

interface AccountRow {
  id: string;
  name: string;
  type: string;
  last4: string | null;
  isBudgetAccount: boolean;
  archived: boolean;
  institutionName: string;
  importProfileKey: string;
}

export function Accounts() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [type, setType] = useState<string>(ACCOUNT_TYPES[0]);
  const [last4, setLast4] = useState('');
  const [importProfileKey, setImportProfileKey] = useState('');
  const [isBudgetAccount, setIsBudgetAccount] = useState(true);

  const load = useCallback(async () => {
    try {
      setAccounts(await api.get<AccountRow[]>('/accounts'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/accounts', {
        name,
        institutionName,
        type,
        ...(last4 ? { last4 } : {}),
        importProfileKey,
        isBudgetAccount,
      });
      setName('');
      setLast4('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  }

  async function toggleArchived(a: AccountRow) {
    setError(null);
    try {
      await api.patch(`/accounts/${a.id}`, { archived: !a.archived });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  }

  return (
    <main>
      <h1>Accounts</h1>
      {error && <p role="alert">{error}</p>}
      <ul>
        {accounts.map((a) => (
          <li key={a.id}>
            <strong>{a.name}</strong> — {a.institutionName}, {a.type}
            {a.last4 && ` ••${a.last4}`}
            {!a.isBudgetAccount && ' (tracking only)'}
            {a.archived && <em> [archived]</em>}{' '}
            <button type="button" onClick={() => void toggleArchived(a)}>
              {a.archived ? 'Unarchive' : 'Archive'}
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={create}>
        <h2>New account</h2>
        <label>
          Name <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label>
          Institution{' '}
          <input value={institutionName} onChange={(e) => setInstitutionName(e.target.value)} required />
        </label>
        <label>
          Type{' '}
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Last 4{' '}
          <input value={last4} onChange={(e) => setLast4(e.target.value)} pattern="\d{4}" maxLength={4} />
        </label>
        <label>
          Import profile key{' '}
          <input value={importProfileKey} onChange={(e) => setImportProfileKey(e.target.value)} required />
        </label>
        <label>
          <input
            type="checkbox"
            checked={isBudgetAccount}
            onChange={(e) => setIsBudgetAccount(e.target.checked)}
          />{' '}
          Budget account
        </label>
        <button type="submit">Add account</button>
      </form>
    </main>
  );
}
