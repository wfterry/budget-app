'use client';

import { createContext, useContext } from 'react';

export interface SessionUser {
  email: string;
  householdId: string;
  role: string;
}

export const SessionContext = createContext<SessionUser | null>(null);

export function useSession(): SessionUser {
  const user = useContext(SessionContext);
  if (!user) throw new Error('useSession must be used inside <AuthGate>');
  return user;
}
