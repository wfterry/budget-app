'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Chip, Form } from '@heroui/react';
import { api } from '../api/client';
import { ErrorAlert, PageHeader, Panel, SelectField } from '../components/ui';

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

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warning' | 'danger' }) {
  const color = tone && value > 0 ? (tone === 'danger' ? 'text-danger' : 'text-warning') : '';
  return <p className={`rounded-xl bg-default px-4 py-3 text-lg font-semibold tabular-nums ${color}`}>{`${label}: ${value}`}</p>;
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
    <div>
      <PageHeader title="Import" description="Upload a bank export, check the preview, then confirm." />
      <ErrorAlert message={error} />

      <Panel title="Upload">
        <Form onSubmit={runPreview} className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
          <SelectField
            label="Account"
            value={selected}
            onChange={setAccountId}
            options={accounts.map((a) => ({ value: a.id, label: a.name }))}
          />
          <label className="flex flex-col gap-1 text-sm font-medium">
            File
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="rounded-xl border border-border bg-default px-3 py-1.5 text-sm font-normal file:mr-3 file:rounded-lg file:border-0 file:bg-default file:px-3 file:py-1 file:text-sm file:text-foreground"
            />
          </label>
          <Button type="submit" isDisabled={busy || !file || !selected} isPending={busy && !preview}>
            Preview import
          </Button>
        </Form>
      </Panel>

      {preview && (
        <Panel title="Preview" aria-label="Import preview">
          <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <li><Stat label="New" value={preview.counts.new} /></li>
            <li><Stat label="Duplicate" value={preview.counts.duplicate} /></li>
            <li><Stat label="Flagged" value={preview.counts.flagged} tone="warning" /></li>
            <li><Stat label="Errors" value={preview.counts.errors} tone="danger" /></li>
          </ul>
          {preview.flaggedRows.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-2 text-sm font-semibold">Flagged days</h3>
              <ul className="flex flex-wrap gap-2">
                {preview.flaggedRows.map((d) => (
                  <li key={d}>
                    <Chip color="warning">{d}</Chip>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {preview.errorRows.length > 0 && (
            <div className="mb-4">
              <h3 className="mb-2 text-sm font-semibold">Error rows</h3>
              <ul className="list-inside list-disc text-sm text-danger">
                {preview.errorRows.map((r) => (
                  <li key={`${r.line}-${r.message}`}>
                    Line {r.line}: {r.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Button onPress={() => void confirm()} isDisabled={busy}>
            Confirm import
          </Button>
        </Panel>
      )}

      {result && (
        <Alert status="success">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description role="status">
              Inserted: {result.inserted}, Skipped: {result.skipped}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </div>
  );
}
