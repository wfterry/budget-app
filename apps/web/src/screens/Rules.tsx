'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Chip, Form } from '@heroui/react';
import { Pencil, Trash2 } from 'lucide-react';
import { MATCH_TYPES, type RuleDto } from '@budget/shared';
import { api } from '../api/client';
import { centsToDollars, dollarsToCents, formatCents } from '../lib/money';
import { flattenCategories, type CategoryGroup } from '../lib/categories';
import { CheckboxField, ErrorAlert, Field, PageHeader, Panel, SelectField } from '../components/ui';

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

  const startEdit = (r: RuleDto) => {
    setEditingId(r.id);
    setDraft(toDraft(r));
    setPreviewCount(null);
  };

  return (
    <div>
      <PageHeader title="Rules" description="Rename, categorise or flag transfers automatically when transactions are imported." />
      <ErrorAlert message={error} />

      <Panel>
        {rules.length === 0 ? (
          <p className="text-sm text-muted">No rules yet.</p>
        ) : (
          <ul aria-label="Rules list" className="divide-y divide-separator">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
                  <Chip size="sm" variant="secondary">
                    {r.matchType}
                  </Chip>
                  <span className="font-medium">“{r.matchText}”</span>
                  {r.amountMinCents != null && <span className="text-muted">min {formatCents(r.amountMinCents)}</span>}
                  {r.amountMaxCents != null && <span className="text-muted">max {formatCents(r.amountMaxCents)}</span>}
                  {r.renameTo && <span>→ rename {r.renameTo}</span>}
                  {r.setsCategoryId && <span>→ {catLabel(r.setsCategoryId)}</span>}
                  {r.setsTransfer != null && <span>→ transfer: {r.setsTransfer ? 'yes' : 'no'}</span>}
                  <span className="text-muted">
                    (priority {r.priority}
                    {r.enabled ? '' : ', disabled'})
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onPress={() => startEdit(r)}>
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                  <Button size="sm" variant="danger-soft" onPress={() => void remove(r.id)}>
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={editingId ? 'Edit rule' : 'New rule'}>
        <Form onSubmit={save} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Match text" value={draft.matchText} onChange={(v) => set('matchText', v)} isRequired />
          <SelectField
            label="Match type"
            value={draft.matchType}
            onChange={(v) => set('matchType', v)}
            options={MATCH_TYPES.map((t) => ({ value: t, label: t }))}
          />
          <Field label="Priority" type="number" value={draft.priority} onChange={(v) => set('priority', v)} />
          <Field label="Min amount" value={draft.amountMin} onChange={(v) => set('amountMin', v)} inputMode="decimal" />
          <Field label="Max amount" value={draft.amountMax} onChange={(v) => set('amountMax', v)} inputMode="decimal" />
          <Field label="Rename to" value={draft.renameTo} onChange={(v) => set('renameTo', v)} />
          <SelectField
            label="Category"
            value={draft.categoryId}
            onChange={(v) => set('categoryId', v)}
            options={[{ value: '', label: '(none)' }, ...categories.map((c) => ({ value: c.id, label: c.label }))]}
          />
          <SelectField
            label="Transfer"
            value={draft.setsTransfer}
            onChange={(v) => set('setsTransfer', v as Draft['setsTransfer'])}
            options={[
              { value: '', label: '(leave unchanged)' },
              { value: 'yes', label: 'Mark as transfer' },
              { value: 'no', label: 'Mark as not a transfer' },
            ]}
          />
          <div className="flex items-end">
            <CheckboxField label="Enabled" isSelected={draft.enabled} onChange={(v) => set('enabled', v)} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3">
            <Button type="submit">Save rule</Button>
            <Button variant="secondary" onPress={() => void preview()}>
              Preview changes
            </Button>
            {editingId && (
              <Button
                variant="ghost"
                onPress={() => {
                  setEditingId(null);
                  setDraft(EMPTY);
                }}
              >
                Cancel edit
              </Button>
            )}
          </div>
          {previewCount !== null && (
            <Alert status="accent" className="sm:col-span-2 lg:col-span-3">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description role="status">This rule would change {previewCount} transactions.</Alert.Description>
              </Alert.Content>
            </Alert>
          )}
        </Form>
      </Panel>
    </div>
  );
}
