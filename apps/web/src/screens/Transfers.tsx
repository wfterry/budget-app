'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Table } from '@heroui/react';
import { api } from '../api/client';
import { formatCents } from '../lib/money';
import { ErrorAlert, PageHeader, Panel } from '../components/ui';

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
    <div>
      <PageHeader title="Transfers" description="Money moving between your own accounts, so it isn't counted as spending." />
      <ErrorAlert message={error} />

      <Panel title="Suggested pairs">
        {suggestions.length === 0 ? (
          <p className="text-sm text-muted">No suggestions.</p>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Suggested transfer pairs" className="min-w-[720px]">
                <Table.Header>
                  <Table.Column isRowHeader>Out</Table.Column>
                  <Table.Column className="text-right">Amount</Table.Column>
                  <Table.Column>In</Table.Column>
                  <Table.Column className="text-right">Amount</Table.Column>
                  <Table.Column>Days apart</Table.Column>
                  <Table.Column className="text-right">Decision</Table.Column>
                </Table.Header>
                <Table.Body>
                  {suggestions.map((s) => (
                    <Table.Row key={s.id} id={s.id}>
                      <Table.Cell>
                        <div className="font-medium">{s.outPayee}</div>
                        <div className="text-xs text-muted">{s.outPostedOn}</div>
                      </Table.Cell>
                      <Table.Cell className="text-right tabular-nums">{formatCents(s.outAmountCents)}</Table.Cell>
                      <Table.Cell>
                        <div className="font-medium">{s.inPayee}</div>
                        <div className="text-xs text-muted">{s.inPostedOn}</div>
                      </Table.Cell>
                      <Table.Cell className="text-right tabular-nums">{formatCents(s.inAmountCents)}</Table.Cell>
                      <Table.Cell>{s.daysApart}</Table.Cell>
                      <Table.Cell>
                        <div className="flex justify-end gap-2">
                          <Button size="sm" isDisabled={busy.has(s.id)} onPress={() => void decide(s.id, 'confirm')}>
                            Confirm
                          </Button>
                          <Button size="sm" variant="secondary" isDisabled={busy.has(s.id)} onPress={() => void decide(s.id, 'reject')}>
                            Reject
                          </Button>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Panel>

      <Panel title="Unmatched transfers">
        {unmatched.length === 0 ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Unmatched transfers" className="min-w-[480px]">
                <Table.Header>
                  <Table.Column>Date</Table.Column>
                  <Table.Column isRowHeader>Payee</Table.Column>
                  <Table.Column className="text-right">Amount</Table.Column>
                </Table.Header>
                <Table.Body>
                  {unmatched.map((u) => (
                    <Table.Row key={u.id} id={u.id}>
                      <Table.Cell className="text-muted">{u.postedOn}</Table.Cell>
                      <Table.Cell>{u.payee}</Table.Cell>
                      <Table.Cell className="text-right tabular-nums">{formatCents(u.amountCents)}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Panel>
    </div>
  );
}
