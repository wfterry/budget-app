import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CATEGORY_KINDS } from '@budget/shared';
import { api } from '../api/client';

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
    <main>
      <h1>Categories</h1>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="Category tree">
        {groups.map((g) => (
          <li key={g.id}>
            <strong>{g.name}</strong>
            {g.archived && <em> (archived)</em>}
            <ul>
              {g.categories.map((c) => (
                <li key={c.id}>
                  <span>{c.name}</span> <small>{c.kind}</small>
                  {c.archived && <em> (archived)</em>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <form onSubmit={addGroup}>
        <h2>New group</h2>
        <label>
          Group name <input value={groupName} onChange={(e) => setGroupName(e.target.value)} required />
        </label>
        <button type="submit">Add group</button>
      </form>

      <form onSubmit={addCategory}>
        <h2>New subcategory</h2>
        <label>
          Group{' '}
          <select value={catGroupId || groups[0]?.id || ''} onChange={(e) => setCatGroupId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Subcategory name <input value={catName} onChange={(e) => setCatName(e.target.value)} required />
        </label>
        <label>
          Kind{' '}
          <select value={catKind} onChange={(e) => setCatKind(e.target.value)}>
            {CATEGORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={groups.length === 0}>
          Add subcategory
        </button>
      </form>
    </main>
  );
}
