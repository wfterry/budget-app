import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

describe('Transactions paging', () => {
  it('asks for one page at a time and shows the range', async () => {
    const urls: string[] = [];
    const rows = (start: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `t${start + i}`, accountId: 'a1', postedOn: '2026-11-02', amountCents: '-100',
        payee: `Payee ${start + i}`, categoryId: null, isTransfer: false,
      }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url === '/api/accounts' || url === '/api/categories') return new Response('[]', { status: 200 });
        if (url.startsWith('/api/transactions')) {
          const offset = Number(new URL(url, 'http://x').searchParams.get('offset'));
          return new Response(JSON.stringify(rows(offset, offset === 0 ? 50 : 10)), {
            status: 200,
            headers: { 'x-total-count': '60' },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );
    const u = userEvent.setup();
    render(<Transactions />);
    expect(await screen.findByText('Showing 1–50 of 60')).toBeInTheDocument();
    expect(urls.find((x) => x.startsWith('/api/transactions'))).toMatch(/limit=50&offset=0/);
    await u.click(screen.getByRole('button', { name: /Next/ }));
    expect(await screen.findByText('Showing 51–60 of 60')).toBeInTheDocument();
    expect(screen.getByText('Payee 55')).toBeInTheDocument();
    expect(urls.at(-1)).toMatch(/limit=50&offset=50/);
  });
});

