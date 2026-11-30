import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Transfers } from './Transfers';

afterEach(() => vi.unstubAllGlobals());

describe('Transfers page', () => {
  it('renders a suggestion with formatted amounts and an unmatched row', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/transfers/suggestions')
          return new Response(
            JSON.stringify({
              suggestions: [
                {
                  id: 's1', outTxnId: 'o1', inTxnId: 'i1', daysApart: 1,
                  outPayee: 'Transfer to Savings', outAmountCents: '-50000', outPostedOn: '2026-11-03',
                  inPayee: 'Deposit', inAmountCents: '50000', inPostedOn: '2026-11-04',
                },
              ],
              unmatched: [
                { id: 'u1', accountId: 'a1', postedOn: '2026-11-05', payee: 'Deposit from Vacation', amountCents: '12345' },
              ],
            }),
            { status: 200 },
          );
        return new Response('{}', { status: 404 });
      }),
    );
    render(<Transfers />);
    expect(await screen.findByText('-$500.00')).toBeInTheDocument();
    expect(screen.getByText('$500.00')).toBeInTheDocument();
    expect(screen.getByText('$123.45')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });
});
