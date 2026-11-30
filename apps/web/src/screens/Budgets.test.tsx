import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Budgets } from './Budgets';

afterEach(() => vi.unstubAllGlobals());

const tree = [
  {
    id: 'g1', name: 'Living', archived: false,
    categories: [
      { id: 'c1', name: 'Groceries', kind: 'expense', archived: false },
      { id: 'c2', name: 'Fun', kind: 'expense', archived: false },
      { id: 'c3', name: 'Salary', kind: 'income', archived: false },
    ],
  },
];

function setup() {
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body as string | undefined });
      const ok = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
      if (url === '/api/categories') return ok(tree);
      if (url.startsWith('/api/budgets?')) return ok([{ categoryId: 'c1', budgetedCents: '20000' }]);
      if (url.startsWith('/api/reports/monthly'))
        return ok({
          month: '2026-11', incomeCents: '0', spendingCents: '24000', netCents: '-24000',
          bySubcategory: [{ categoryId: 'c1', group: 'Living', name: 'Groceries', kind: 'expense', netCents: '24000' }],
        });
      if (url === '/api/budgets/suggest') return ok([{ categoryId: 'c2', suggestedCents: '5050' }]);
      if (method === 'PUT') return ok({});
      return new Response('{}', { status: 404 });
    }),
  );
  return calls;
}

describe('Budgets page', () => {
  it('shows remaining -$40.00 and Over marker when overspent', async () => {
    setup();
    render(<Budgets />);
    expect(await screen.findByText('-$40.00')).toBeInTheDocument();
    expect(screen.getByText('Over')).toBeInTheDocument();
    expect(screen.getByText('Living → Groceries').closest('tr')).toHaveClass('over');
  });

  it('shows a dash for a category with no budget', async () => {
    setup();
    render(<Budgets />);
    const row = (await screen.findByText('Living → Fun')).closest('tr')!;
    expect(row).toHaveTextContent('—');
    expect(row).not.toHaveClass('over');
  });

  it('suggestion fills the input and does not PUT until Save', async () => {
    const calls = setup();
    const user = userEvent.setup();
    render(<Budgets />);
    await screen.findByText('Living → Fun');
    await user.click(screen.getByRole('button', { name: 'Suggest from history' }));
    const input = await screen.findByLabelText('Budget for Living → Fun');
    await waitFor(() => expect(input).toHaveValue('50.50'));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Save budget' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toMatch(/^\/api\/budgets\/\d{4}-\d{2}\/c2$/);
    expect(JSON.parse(put.body!)).toEqual({ budgetedCents: '5050' });
  });

  it('non-digit dollar entry shows an error and does not PUT', async () => {
    const calls = setup();
    const user = userEvent.setup();
    render(<Budgets />);
    const input = await screen.findByLabelText('Budget for Living → Fun');
    await user.type(input, 'abc');
    await user.click(screen.getByRole('button', { name: 'Save budget' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('negative entry is rejected too', async () => {
    const calls = setup();
    const user = userEvent.setup();
    render(<Budgets />);
    const input = await screen.findByLabelText('Budget for Living → Fun');
    await user.type(input, '-5');
    await user.click(screen.getByRole('button', { name: 'Save budget' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});
