'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from '@heroui/react';
import { api, ApiError } from '../../api/client';
import { SessionContext, type SessionUser } from '../../lib/session';

/** Loads the session; signed-out visitors go to /login, signed-in ones see children. */
export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    let live = true;
    api
      .get<SessionUser>('/session')
      .then((u) => live && setUser(u))
      .catch((err) => {
        // Only a 401 means "not logged in"; anything else is treated the same so the user can retry.
        if (!(err instanceof ApiError) || err.status !== 401) console.error(err);
        if (live) router.replace('/login');
      });
    return () => {
      live = false;
    };
  }, [router]);

  if (!user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner aria-label="Loading" />
      </div>
    );
  }
  return <SessionContext.Provider value={user}>{children}</SessionContext.Provider>;
}
