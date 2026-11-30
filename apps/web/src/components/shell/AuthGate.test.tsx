import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthGate } from './AuthGate';
import { useSession } from '../../lib/session';

const replace = vi.fn();
const router = { replace, push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

function Who() {
  return <p>{useSession().email}</p>;
}

describe('AuthGate', () => {
  it('sends a signed-out visitor to /login', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"unauthorized"}', { status: 401 })));
    render(<AuthGate><Who /></AuthGate>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it('renders children with the session user once signed in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ email: 'owner@example.test', householdId: 'h1', role: 'owner' }), { status: 200 })),
    );
    render(<AuthGate><Who /></AuthGate>);
    expect(await screen.findByText('owner@example.test')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});
