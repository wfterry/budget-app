import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MATCH_TYPES, type RuleDto } from '@budget/shared';
import { api } from '../api/client';
import { centsToDollars, dollarsToCents, formatCents } from '../lib/money';
import { flattenCategories, type CategoryGroup } from '../lib/categories';

interface Draft {
  matchText: string;
  matchType: string;
  amountMin: string;
  amountMax: string;
  renameTo: string;
  categoryId: string;
  setsTransfer: '' | 'yes' | 'no';
  priority: string;
  enabled: boolean;
}

const EMPTY: Draft = {
  matchText: '',
  matchType: 'contains',
  amountMin: '',
  amountMax: '',
  renameTo: '',
  categoryId: '',
  setsTransfer: '',
  priority: '100',
  enabled: true,
};

function toDraft(r: RuleDto): Draft {
  return {
    matchText: r.matchText,
    matchType: r.matchType,
    amountMin: centsToDollars(r.amountMinCents),
    amountMax: centsToDollars(r.amountMaxCents),
    renameTo: r.renameTo ?? '',
    categoryId: r.setsCategoryId ?? '',
    setsTransfer: r.setsTransfer == null ? '' : r.setsTransfer ? 'yes' : 'no',
    priority: String(r.priority),
    enabled: r.enabled,
  };
}

/** Build the API body; returns an error string for locally invalid amounts. */
function toBody(d: Draft): { body?: Record<string, unknown>; error?: string } {
  const min = dollarsToCents(d.amountMin);
  const max = dollarsToCents(d.amountMax);
  if (min === undefined || max === undefined) return { error: 'Amounts must be decimal dollars like 12.50' };
  const priority = Number(d.priority);
  if (!Number.isInteger(priority)) return { error: 'Priority must be an integer' };
  return {
    body: {
      matchText: d.matchText,
      matchType: d.matchType,
      amountMinCents: min,
      amountMaxCents: max,
      renameTo: d.renameTo.trim() === '' ? null : d.renameTo,
      setsCategoryId: d.categoryId || null,
      setsTransfer: d.setsTransfer === '' ? null : d.setsTransfer === 'yes',
      priority,
      enabled: d.enabled,
    },
  };
}

export function Rules() {
  const [rules, setRules] = useState<RuleDto[]>([]);
  const [categories, setCategories] = useState<{ id: string; label: string }[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewCount, setPreviewCount] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setRules(await api.get<RuleDto[]>('/rules'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => {
    void load();
    api
      .get<CategoryGroup[]>('/categories')
      .then((g) => setCategories(flattenCategories(g)))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load'));
  }, [load]);

  const catLabel = (id: string | null) => categories.find((c) => c.id === id)?.label ?? id ?? '';
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const { body, error: localErr } = toBody(draft);
    if (!body) return setError(localErr!);
    try {
      if (editingId) await api.patch(`/rules/${editingId}`, body);
      else await api.post('/rules', body);
      setDraft(EMPTY);
      setEditingId(null);
      setPreviewCount(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function preview() {
    setError(null);
    setPreviewCount(null);
    const { body, error: localErr } = toBody(draft);
    if (!body) return setError(localErr!);
    try {
      const res = await api.post<{ changed: number }>('/rules/preview', body);
      setPreviewCount(res.changed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api.delete(`/rules/${id}`);
      if (editingId === id) {
        setEditingId(null);
        setDraft(EMPTY);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <main>
      <h1>Rules</h1>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="Rules list">
        {rules.map((r) => (
          <li key={r.id}>
            <code>{r.matchType}</code> “{r.matchText}”
            {r.amountMinCents != null && <> min {formatCents(r.amountMinCents)}</>}
            {r.amountMaxCents != null && <> max {formatCents(r.amountMaxCents)}</>}
            {r.renameTo && <> → rename {r.renameTo}</>}
            {r.setsCategoryId && <> → {catLabel(r.setsCategoryId)}</>}
            {r.setsTransfer != null && <> → transfer: {r.setsTransfer ? 'yes' : 'no'}</>} (priority {r.priority}
            {r.enabled ? '' : ', disabled'}){' '}
            <button
              type="button"
              onClick={() => {
                setEditingId(r.id);
                setDraft(toDraft(r));
                setPreviewCount(null);
              }}
            >
              Edit
            </button>{' '}
            <button type="button" onClick={() => void remove(r.id)}>
              Delete
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={save}>
        <h2>{editingId ? 'Edit rule' : 'New rule'}</h2>
        <label>
          Match text <input value={draft.matchText} onChange={(e) => set('matchText', e.target.value)} required />
        </label>
        <label>
          Match type{' '}
          <select value={draft.matchType} onChange={(e) => set('matchType', e.target.value)}>
            {MATCH_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Min amount <input value={draft.amountMin} onChange={(e) => set('amountMin', e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Max amount <input value={draft.amountMax} onChange={(e) => set('amountMax', e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Rename to <input value={draft.renameTo} onChange={(e) => set('renameTo', e.target.value)} />
        </label>
        <label>
          Category{' '}
          <select value={draft.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">(none)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Transfer{' '}
          <select value={draft.setsTransfer} onChange={(e) => set('setsTransfer', e.target.value as Draft['setsTransfer'])}>
            <option value="">(leave unchanged)</option>
            <option value="yes">Mark as transfer</option>
            <option value="no">Mark as not a transfer</option>
          </select>
        </label>
        <label>
          Priority <input type="number" value={draft.priority} onChange={(e) => set('priority', e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Enabled
        </label>
        <button type="button" onClick={() => void preview()}>
          Preview changes
        </button>
        <button type="submit">Save rule</button>
        {editingId && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setDraft(EMPTY);
            }}
          >
            Cancel edit
          </button>
        )}
        {previewCount !== null && <p role="status">This rule would change {previewCount} transactions.</p>}
      </form>
    </main>
  );
}
