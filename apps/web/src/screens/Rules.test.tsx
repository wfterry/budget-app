import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Rules } from './Rules';

afterEach(() => vi.unstubAllGlobals());

describe('Rules page', () => {
  it('shows the API error text for an invalid regex', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/rules' && (!init || init.method === 'GET')) return new Response('[]', { status: 200 });
      if (url === '/api/categories') return new Response('[]', { status: 200 });
      if (url === '/api/rules' && init?.method === 'POST')
        return new Response(JSON.stringify({ error: 'invalid regex' }), { status: 400 });
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<Rules />);
    await screen.findByRole('heading', { name: 'Rules' });
    await userEvent.type(screen.getByLabelText('Match text'), '(');
    await userEvent.click(screen.getByRole('button', { name: /Match type/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'regex' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid regex');
  });
});
