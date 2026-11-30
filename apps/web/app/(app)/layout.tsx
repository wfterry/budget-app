'use client';

import type { ReactNode } from 'react';
import { AuthGate } from '../../src/components/shell/AuthGate';
import { AppShell } from '../../src/components/shell/AppShell';
import { useSession } from '../../src/lib/session';

function Shell({ children }: { children: ReactNode }) {
  return <AppShell user={useSession()}>{children}</AppShell>;
}

export default function SignedInLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <Shell>{children}</Shell>
    </AuthGate>
  );
}
