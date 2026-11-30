import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Reports } from './Reports';
import { groupExpenseTotals } from '../components/charts/GroupDonut';
import { formatCents } from '../lib/money';

afterEach(() => vi.unstubAllGlobals());

function stub(summary: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/reports/monthly')) return new Response(JSON.stringify(summary), { status: 200 });
      return new Response('{}', { status: 404 });
    }),
  );
}

describe('Reports monthly view', () => {
  it('renders income, spending and net tiles from the summary', async () => {
    stub({
      month: '2026-11',
      incomeCents: '10500',
      spendingCents: '4000',
      netCents: '6500',
      bySubcategory: [
        { categoryId: 'c1', group: 'Food', name: 'Groceries', kind: 'expense', netCents: '-4000' },
      ],
    });
    render(<Reports />);
    const tile = (label: string) => screen.getByText(label).closest('.report-tile') as HTMLElement;
    await screen.findByText('$105.00');
    expect(within(tile('Income')).getByText('$105.00')).toBeInTheDocument();
    expect(within(tile('Spending')).getByText('$40.00')).toBeInTheDocument();
    expect(within(tile('Net')).getByText('$65.00')).toBeInTheDocument();
    expect(screen.getByText('Income')).toBeInTheDocument();
    expect(screen.getByText('Spending')).toBeInTheDocument();
    expect(screen.getByText('Net')).toBeInTheDocument();
  });

  it('renders zero tiles for an empty month without crashing', async () => {
    stub({ month: '2026-11', incomeCents: '0', spendingCents: '0', netCents: '0', bySubcategory: [] });
    render(<Reports />);
    expect((await screen.findAllByText('$0.00')).length).toBe(3);
  });
});

describe('groupExpenseTotals', () => {
  it('sums expense lines per group with BigInt and ignores non-expense lines', () => {
    const totals = groupExpenseTotals([
      { categoryId: '1', group: 'Food', name: 'Groceries', kind: 'expense', netCents: '-900719925474099100' },
      { categoryId: '2', group: 'Food', name: 'Dining', kind: 'expense', netCents: '-1234' },
      { categoryId: '3', group: 'Pay', name: 'Salary', kind: 'income', netCents: '500000' },
    ]);
    expect(totals).toHaveLength(1);
    expect(totals[0]!.group).toBe('Food');
    expect(formatCents(totals[0]!.cents)).toBe('$9,007,199,254,741,003.34');
  });
});
