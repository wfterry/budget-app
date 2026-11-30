import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Import } from './Import';

const accounts = [
  { id: 'a1', name: 'Checking', archived: false },
  { id: 'a2', name: 'Old', archived: true },
];

afterEach(() => vi.unstubAllGlobals());

describe('Import page', () => {
  it('shows new and duplicate counts from the preview response', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/accounts') return new Response(JSON.stringify(accounts), { status: 200 });
      if (url === '/api/imports/preview')
        return new Response(
          JSON.stringify({
            importId: 'i1',
            counts: { new: 7, duplicate: 3, flagged: 1, errors: 1 },
            flaggedRows: ['2026-01-05'],
            errorRows: [{ line: 4, message: 'bad date' }],
          }),
          { status: 200 },
        );
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<Import />);
    // The account select defaults to the first active account and never lists archived ones.
    const trigger = await screen.findByRole('button', { name: /Account/ });
    await waitFor(() => expect(trigger).toHaveTextContent('Checking'));
    await userEvent.click(trigger);
    expect(await screen.findByRole('option', { name: 'Checking' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    const file = new File(['a,b'], 'x.csv', { type: 'text/csv' });
    await userEvent.upload(screen.getByLabelText(/file/i), file);
    await userEvent.click(screen.getByRole('button', { name: /preview/i }));
    expect(await screen.findByText('New: 7')).toBeInTheDocument();
    expect(screen.getByText('Duplicate: 3')).toBeInTheDocument();
    expect(screen.getByText('2026-01-05')).toBeInTheDocument();
    expect(screen.getByText(/Line 4: bad date/)).toBeInTheDocument();
  });
});
