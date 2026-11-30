import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Transactions } from './Transactions';
import { formatCents } from '../lib/money';

afterEach(() => vi.unstubAllGlobals());

describe('formatCents', () => {
  it('handles edge cases without Number', () => {
    expect(formatCents('5')).toBe('$0.05');
    expect(formatCents('123456789012345678901')).toBe('$1,234,567,890,123,456,789.01');
  });
});

describe('Transactions page', () => {
  it('formats -290 cents as -$2.90', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/accounts') return new Response('[]', { status: 200 });
      if (url === '/api/categories') return new Response('[]', { status: 200 });
      if (url.startsWith('/api/transactions'))
        return new Response(
          JSON.stringify([
            { id: 't1', accountId: 'a1', postedOn: '2026-11-02', amountCents: '-290', payee: 'Coffee', categoryId: null, isTransfer: false },
          ]),
          { status: 200 },
        );
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<Transactions />);
    expect(await screen.findByText('-$2.90')).toBeInTheDocument();
    expect(screen.getByText('Coffee')).toBeInTheDocument();
  });
});
