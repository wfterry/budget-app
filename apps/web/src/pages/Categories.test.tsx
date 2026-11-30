import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Categories } from './Categories';

const tree = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Kids',
    sortOrder: 0,
    archived: false,
    categories: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        groupId: '11111111-1111-4111-8111-111111111111',
        name: "Sam's School",
        kind: 'expense',
        sortOrder: 0,
        archived: false,
      },
    ],
  },
];

afterEach(() => vi.unstubAllGlobals());

describe('Categories page', () => {
  it("renders Sam's School under Kids", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(tree), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<Categories />);
    const kids = (await screen.findByText('Kids', { selector: 'strong' })).closest('li')!;
    expect(within(kids).getByText("Sam's School")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/categories',
      expect.objectContaining({ credentials: 'include' }),
    );
  });
});
