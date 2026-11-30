'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Chip, Form, Table } from '@heroui/react';
import { ACCOUNT_TYPES } from '@budget/shared';
import { api } from '../api/client';
import { CheckboxField, ErrorAlert, Field, PageHeader, Panel, SelectField } from '../components/ui';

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

const typeLabel = (t: string) => t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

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
    <div>
      <PageHeader title="Accounts" description="Bank accounts and cards you import from." />
      <ErrorAlert message={error} />

      <Panel>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted">No accounts yet. Add one below.</p>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Accounts" className="min-w-[560px]">
                <Table.Header>
                  <Table.Column isRowHeader>Name</Table.Column>
                  <Table.Column>Institution</Table.Column>
                  <Table.Column>Type</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column className="text-right">Actions</Table.Column>
                </Table.Header>
                <Table.Body>
                  {accounts.map((a) => (
                    <Table.Row key={a.id} id={a.id}>
                      <Table.Cell>
                        <span className="font-medium">{a.name}</span>
                        {a.last4 && <span className="ml-2 text-muted">••{a.last4}</span>}
                      </Table.Cell>
                      <Table.Cell>{a.institutionName}</Table.Cell>
                      <Table.Cell>{typeLabel(a.type)}</Table.Cell>
                      <Table.Cell>
                        <div className="flex flex-wrap gap-1">
                          {a.archived && <Chip size="sm">Archived</Chip>}
                          {!a.isBudgetAccount && <Chip size="sm" color="warning">Tracking only</Chip>}
                          {!a.archived && a.isBudgetAccount && <Chip size="sm" color="success">Active</Chip>}
                        </div>
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        <Button size="sm" variant="secondary" onPress={() => void toggleArchived(a)}>
                          {a.archived ? 'Unarchive' : 'Archive'}
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Panel>

      <Panel title="New account">
        <Form onSubmit={create} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Name" value={name} onChange={setName} isRequired />
          <Field label="Institution" value={institutionName} onChange={setInstitutionName} isRequired />
          <SelectField
            label="Type"
            value={type}
            onChange={setType}
            options={ACCOUNT_TYPES.map((t) => ({ value: t, label: typeLabel(t) }))}
          />
          <Field label="Last 4" value={last4} onChange={setLast4} pattern="\d{4}" maxLength={4} inputMode="numeric" />
          <Field label="Import profile key" value={importProfileKey} onChange={setImportProfileKey} isRequired />
          <div className="flex items-end">
            <CheckboxField label="Budget account" isSelected={isBudgetAccount} onChange={setIsBudgetAccount} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Button type="submit">Add account</Button>
          </div>
        </Form>
      </Panel>
    </div>
  );
}
