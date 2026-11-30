import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, ApiError } from './api/client';
import { Accounts } from './pages/Accounts';
import { Budgets } from './pages/Budgets';
import { Categories } from './pages/Categories';
import { Import } from './pages/Import';
import { Login } from './pages/Login';
import { Reports } from './pages/Reports';
import { Rules } from './pages/Rules';
import { Transactions } from './pages/Transactions';
import { Transfers } from './pages/Transfers';

export interface SessionUser {
  email: string;
  householdId: string;
  role: string;
}

type AuthState = { status: 'loading' } | { status: 'anon' } | { status: 'user'; user: SessionUser };

function Protected({ auth, children }: { auth: AuthState; children: React.ReactNode }) {
  if (auth.status === 'loading') return <p>Loading…</p>;
  if (auth.status === 'anon') return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const navigate = useNavigate();

  useEffect(() => {
    api
      .get<SessionUser>('/session')
      .then((user) => setAuth({ status: 'user', user }))
      .catch((err) => {
        // Only a 401 means "not logged in"; anything else is treated the same so the user can retry.
        if (!(err instanceof ApiError) || err.status !== 401) console.error(err);
        setAuth({ status: 'anon' });
      });
  }, []);

  return (
    <>
      {auth.status === 'user' && (
        <nav>
          <Link to="/accounts">Accounts</Link> <Link to="/categories">Categories</Link>{' '}
          <Link to="/transactions">Transactions</Link> <Link to="/import">Import</Link>{' '}
          <Link to="/rules">Rules</Link> <Link to="/transfers">Transfers</Link>{' '}
          <Link to="/reports">Reports</Link> <Link to="/budgets">Budgets</Link>{' '}
          <span>{auth.user.email}</span>
        </nav>
      )}
      <Routes>
        <Route
          path="/login"
          element={
            <Login
              onLoggedIn={async () => {
                setAuth({ status: 'user', user: await api.get<SessionUser>('/session') });
                navigate('/accounts');
              }}
            />
          }
        />
        <Route path="/accounts" element={<Protected auth={auth}><Accounts /></Protected>} />
        <Route path="/categories" element={<Protected auth={auth}><Categories /></Protected>} />
        <Route path="/transactions" element={<Protected auth={auth}><Transactions /></Protected>} />
        <Route path="/import" element={<Protected auth={auth}><Import /></Protected>} />
        <Route path="/rules" element={<Protected auth={auth}><Rules /></Protected>} />
        <Route path="/transfers" element={<Protected auth={auth}><Transfers /></Protected>} />
        <Route path="/reports" element={<Protected auth={auth}><Reports /></Protected>} />
        <Route path="/budgets" element={<Protected auth={auth}><Budgets /></Protected>} />
        <Route path="*" element={<Navigate to="/accounts" replace />} />
      </Routes>
    </>
  );
}
