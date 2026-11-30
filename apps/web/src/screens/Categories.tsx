'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Chip, Form } from '@heroui/react';
import { CATEGORY_KINDS } from '@budget/shared';
import { api } from '../api/client';
import { ErrorAlert, Field, PageHeader, Panel, SelectField } from '../components/ui';

interface CategoryRow {
  id: string;
  groupId: string;
  name: string;
  kind: string;
  archived: boolean;
}
interface GroupRow {
  id: string;
  name: string;
  archived: boolean;
  categories: CategoryRow[];
}

const kindColor = (k: string) => (k === 'income' ? 'success' : k === 'expense' ? 'default' : 'accent');

export function Categories() {
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [catGroupId, setCatGroupId] = useState('');
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<string>('expense');

  const load = useCallback(async () => {
    try {
      setGroups(await api.get<GroupRow[]>('/categories'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  }

  function addGroup(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api.post('/categories/groups', { name: groupName });
      setGroupName('');
    });
  }

  function addCategory(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api.post('/categories', { groupId: catGroupId || groups[0]?.id, name: catName, kind: catKind });
      setCatName('');
    });
  }

  return (
    <div>
      <PageHeader title="Categories" description="Groups and the subcategories transactions are filed under." />
      <ErrorAlert message={error} />

      {groups.length === 0 ? (
        <Panel>
          <p className="text-sm text-muted">No categories yet. Start with a group below.</p>
        </Panel>
      ) : (
        <ul aria-label="Category tree" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <li key={g.id} className="rounded-2xl bg-surface p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                <strong className="font-semibold">{g.name}</strong>
                {g.archived && <Chip size="sm">archived</Chip>}
              </div>
              <ul className="flex flex-col gap-1.5">
                {g.categories.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className={c.archived ? 'text-muted line-through' : ''}>{c.name}</span>
                    <Chip size="sm" color={kindColor(c.kind)}>
                      {c.kind}
                    </Chip>
                  </li>
                ))}
                {g.categories.length === 0 && <li className="text-sm text-muted">No subcategories</li>}
              </ul>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="New group" className="mb-0">
          <Form onSubmit={addGroup} className="flex flex-col gap-4">
            <Field label="Group name" value={groupName} onChange={setGroupName} isRequired />
            <div>
              <Button type="submit">Add group</Button>
            </div>
          </Form>
        </Panel>

        <Panel title="New subcategory" className="mb-0">
          <Form onSubmit={addCategory} className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Group"
              value={catGroupId || groups[0]?.id || ''}
              onChange={setCatGroupId}
              options={groups.map((g) => ({ value: g.id, label: g.name }))}
            />
            <SelectField label="Kind" value={catKind} onChange={setCatKind} options={CATEGORY_KINDS.map((k) => ({ value: k, label: k }))} />
            <Field label="Subcategory name" value={catName} onChange={setCatName} isRequired className="w-full sm:col-span-2" />
            <div>
              <Button type="submit" isDisabled={groups.length === 0}>
                Add subcategory
              </Button>
            </div>
          </Form>
        </Panel>
      </div>
    </div>
  );
}
