import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';

interface AccountRow {
  id: string;
  name: string;
  archived: boolean;
}
interface Preview {
  importId: string;
  counts: { new: number; duplicate: number; flagged: number; errors: number };
  flaggedRows: string[];
  errorRows: { line: number; message: string }[];
}

export function Import() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [accountId, setAccountId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ inserted: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<AccountRow[]>('/accounts')
      .then((rows) => setAccounts(rows.filter((a) => !a.archived)))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load'));
  }, []);

  const selected = accountId || accounts[0]?.id || '';

  async function runPreview(e: FormEvent) {
    e.preventDefault();
    if (!file || !selected) return;
    setError(null);
    setResult(null);
    setPreview(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('accountId', selected);
      form.append('file', file);
      setPreview(await api.post<Preview>('/imports/preview', form));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!preview) return;
    setError(null);
    setBusy(true);
    try {
      setResult(await api.post<{ inserted: number; skipped: number }>(`/imports/${preview.importId}/confirm`, {}));
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirm failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Import</h1>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={runPreview}>
        <label>
          Account{' '}
          <select value={selected} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          File <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <button type="submit" disabled={busy || !file || !selected}>
          Preview import
        </button>
      </form>

      {preview && (
        <section aria-label="Import preview">
          <h2>Preview</h2>
          <ul>
            <li>New: {preview.counts.new}</li>
            <li>Duplicate: {preview.counts.duplicate}</li>
            <li>Flagged: {preview.counts.flagged}</li>
            <li>Errors: {preview.counts.errors}</li>
          </ul>
          {preview.flaggedRows.length > 0 && (
            <>
              <h3>Flagged days</h3>
              <ul>
                {preview.flaggedRows.map((d) => (
                  <li key={d} style={{ background: '#fff3cd' }}>
                    {d}
                  </li>
                ))}
              </ul>
            </>
          )}
          {preview.errorRows.length > 0 && (
            <>
              <h3>Error rows</h3>
              <ul>
                {preview.errorRows.map((r) => (
                  <li key={`${r.line}-${r.message}`}>
                    Line {r.line}: {r.message}
                  </li>
                ))}
              </ul>
            </>
          )}
          <button type="button" onClick={() => void confirm()} disabled={busy}>
            Confirm import
          </button>
        </section>
      )}

      {result && (
        <p role="status">
          Inserted: {result.inserted}, Skipped: {result.skipped}
        </p>
      )}
    </main>
  );
}
