'use client';

import { useRouter } from 'next/navigation';
import { Login } from '../../src/screens/Login';

export default function LoginPage() {
  const router = useRouter();
  return <Login onLoggedIn={() => router.replace('/accounts')} />;
}
