import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AppShell } from './AppShell';
import { NAV_GROUPS } from './nav';

vi.mock('next/navigation', () => ({
  usePathname: () => '/transactions',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'system', setTheme: vi.fn() }) }));

const user = { email: 'owner@example.test', householdId: 'h1', role: 'owner' };

describe('AppShell', () => {
  it('links every section from the sidebar', () => {
    render(<AppShell user={user}><p>body</p></AppShell>);
    const items = NAV_GROUPS.flatMap((g) => g.items);
    expect(items.map((i) => i.label)).toEqual([
      'Reports', 'Budgets', 'Accounts', 'Transactions', 'Transfers', 'Import', 'Categories', 'Rules',
    ]);
    for (const item of items) {
      expect(screen.getByRole('link', { name: item.label })).toHaveAttribute('href', item.href);
    }
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('marks the current section and offers a menu button for small screens', () => {
    render(<AppShell user={user}><p>body</p></AppShell>);
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Accounts' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeInTheDocument();
  });

  it('shows the signed-in user in the account menu trigger', () => {
    render(<AppShell user={user}><p>body</p></AppShell>);
    expect(screen.getByRole('button', { name: /owner@example\.test/ })).toBeInTheDocument();
  });
});
