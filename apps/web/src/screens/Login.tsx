'use client';

import { useState, type FormEvent } from 'react';
import { Button, Card, Form } from '@heroui/react';
import { Wallet } from 'lucide-react';
import { api } from '../api/client';
import { ErrorAlert, Field } from '../components/ui';
import { ThemeSwitch } from '../components/shell/ThemeSwitch';

export function Login({ onLoggedIn }: { onLoggedIn: () => void | Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.post('/session', { email, password });
      await onLoggedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-background p-4">
      <div className="absolute right-4 top-4">
        <ThemeSwitch />
      </div>
      <Card className="w-full max-w-sm">
        <Card.Header className="items-center gap-3 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Wallet className="size-5" />
          </span>
          <h1 className="text-xl font-semibold">Sign in</h1>
        </Card.Header>
        <Card.Content>
          <ErrorAlert message={error} />
          <Form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="Email" type="email" value={email} onChange={setEmail} isRequired />
            <Field label="Password" type="password" value={password} onChange={setPassword} isRequired />
            <Button type="submit" isPending={busy} className="w-full">
              Sign in
            </Button>
          </Form>
        </Card.Content>
      </Card>
    </div>
  );
}
