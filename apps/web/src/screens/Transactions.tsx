'use client';

import { useCallback, useEffect, useState } from 'react';
import { Chip, Table } from '@heroui/react';
import { api } from '../api/client';
import { formatCents } from '../lib/money';
import { flattenCategories, type CategoryGroup } from '../lib/categories';
import { ErrorAlert, Field, PageHeader, Panel, SelectField } from '../components/ui';
import { PAGE_SIZES, Pager } from '../components/ui/Pager';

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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [total, setTotal] = useState(0);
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
    params.set('limit', String(pageSize));
    params.set('offset', String((page - 1) * pageSize));
    try {
      const res = await api.getPage<TxRow>(`/transactions?${params.toString()}`);
      setRows(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    }
  }, [month, accountId, page, pageSize]);

  // If the list shrank so this page is past the end, step back to the last page.
  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [page, total, pageSize]);

  const goToPage = (p: number) => {
    setPage(p);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  // A different page size, month or account starts again from the first page.
  const changePageSize = (n: number) => {
    setPageSize(n);
    setPage(1);
  };
  const changeMonth = (v: string) => {
    setMonth(v);
    setPage(1);
  };
  const changeAccount = (v: string) => {
    setAccountId(v);
    setPage(1);
  };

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

  const categoryOptions = [{ value: '', label: 'Uncategorized' }, ...categories.map((c) => ({ value: c.id, label: c.label }))];
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';

  return (
    <div>
      <PageHeader
        title="Transactions"
        actions={
          <>
            <Field label="Month" type="month" value={month} onChange={changeMonth} className="w-44" variant="primary" />
            <SelectField
              label="Account"
              value={accountId}
              onChange={changeAccount}
              className="w-56"
              variant="primary"
              options={[{ value: '', label: 'All accounts' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
            />
          </>
        }
      />
      <ErrorAlert message={error} />
      <Panel>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">No transactions for this month.</p>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Transactions" className="min-w-[680px]">
                <Table.Header>
                  <Table.Column>Date</Table.Column>
                  <Table.Column isRowHeader>Payee</Table.Column>
                  <Table.Column className="text-right">Amount</Table.Column>
                  <Table.Column>Category</Table.Column>
                </Table.Header>
                <Table.Body>
                  {rows.map((r) => {
                    const negative = r.amountCents.startsWith('-');
                    return (
                      <Table.Row key={r.id} id={r.id}>
                        <Table.Cell className="whitespace-nowrap text-muted">{r.postedOn}</Table.Cell>
                        <Table.Cell>
                          <div className="font-medium">{r.payee}</div>
                          <div className="flex items-center gap-2 text-xs text-muted">
                            {!accountId && accountName(r.accountId)}
                            {r.isTransfer && <Chip size="sm">Transfer</Chip>}
                          </div>
                        </Table.Cell>
                        <Table.Cell className={`whitespace-nowrap text-right tabular-nums ${negative ? '' : 'text-success'}`}>
                          {formatCents(r.amountCents)}
                        </Table.Cell>
                        <Table.Cell>
                          <SelectField
                            hideLabel
                            label={`Category for ${r.payee}`}
                            value={r.categoryId ?? ''}
                            onChange={(v) => void setCategory(r.id, v || null)}
                            options={categoryOptions}
                            className="w-56"
                          />
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
        <Pager page={page} pageSize={pageSize} total={total} onPageChange={goToPage} onPageSizeChange={changePageSize} />
      </Panel>
    </div>
  );
}
