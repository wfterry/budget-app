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
  function stubPages(total: number) {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url === '/api/accounts' || url === '/api/categories') return new Response('[]', { status: 200 });
        if (url.startsWith('/api/transactions')) {
          const sp = new URL(url, 'http://x').searchParams;
          const offset = Number(sp.get('offset'));
          const n = Math.max(0, Math.min(Number(sp.get('limit')), total - offset));
          const rows = Array.from({ length: n }, (_, i) => ({
            id: `t${offset + i}`, accountId: 'a1', postedOn: '2026-11-02', amountCents: '-100',
            payee: `Payee ${offset + i}`, categoryId: null, isTransfer: false,
          }));
          return new Response(JSON.stringify(rows), { status: 200, headers: { 'x-total-count': String(total) } });
        }
        return new Response('{}', { status: 404 });
      }),
    );
    return urls;
  }
  const txUrls = (urls: string[]) => urls.filter((x) => x.startsWith('/api/transactions'));

  it('shows 10 rows per page by default and asks for one page at a time', async () => {
    const urls = stubPages(60);
    const u = userEvent.setup();
    render(<Transactions />);
    expect(await screen.findByText('Showing 1–10 of 60')).toBeInTheDocument();
    expect(txUrls(urls)[0]).toMatch(/limit=10&offset=0/);
    await u.click(screen.getByRole('button', { name: /Next/ }));
    expect(await screen.findByText('Showing 11–20 of 60')).toBeInTheDocument();
    expect(screen.getByText('Payee 15')).toBeInTheDocument();
    expect(txUrls(urls).at(-1)).toMatch(/limit=10&offset=10/);
  });

  it('changing rows per page reloads from the first page', async () => {
    const urls = stubPages(60);
    const u = userEvent.setup();
    render(<Transactions />);
    await screen.findByText('Showing 1–10 of 60');
    await u.click(screen.getByRole('button', { name: /Next/ }));
    await screen.findByText('Showing 11–20 of 60');
    await u.click(screen.getByRole('button', { name: /Rows per page/ }));
    await u.click(await screen.findByRole('option', { name: '40' }));
    expect(await screen.findByText('Showing 1–40 of 60')).toBeInTheDocument();
    expect(txUrls(urls).at(-1)).toMatch(/limit=40&offset=0/);
  });
});
