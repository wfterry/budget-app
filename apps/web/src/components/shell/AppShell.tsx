'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Avatar, Button, Drawer, Dropdown, Label } from '@heroui/react';
import { LogOut, Menu, Wallet } from 'lucide-react';
import { api } from '../../api/client';
import type { SessionUser } from '../../lib/session';
import { NAV_GROUPS } from './nav';
import { ThemeSwitch } from './ThemeSwitch';

function Brand() {
  return (
    <div className="flex items-center gap-2 px-3 py-4">
      <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
        <Wallet className="size-4" />
      </span>
      <span className="text-lg font-semibold">Budget</span>
    </div>
  );
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-6 px-2">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-1">
          <p className="px-3 text-xs font-medium uppercase tracking-wide text-muted">{group.label}</p>
          {group.items.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? 'bg-accent-soft font-medium text-accent-soft-foreground' : 'text-foreground hover:bg-default'
                }`}
              >
                <Icon className="size-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ user }: { user: SessionUser }) {
  const router = useRouter();
  return (
    <Dropdown>
      <Button variant="ghost" aria-label={`User menu for ${user.email}`} className="gap-2 px-2">
        <Avatar size="sm">
          <Avatar.Fallback>{user.email.slice(0, 1).toUpperCase()}</Avatar.Fallback>
        </Avatar>
        <span className="hidden text-sm sm:inline">{user.email}</span>
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label="User"
          onAction={async (key) => {
            if (key !== 'sign-out') return;
            try {
              await api.delete('/session');
            } finally {
              router.replace('/login');
            }
          }}
        >
          <Dropdown.Item id="sign-out" textValue="Sign out" variant="danger">
            <LogOut className="size-4 shrink-0" />
            <Label>Sign out</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Dashboard frame: sidebar on wide screens, drawer on narrow ones, top bar with theme and account. */
export function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const pathname = (usePathname() ?? '').replace(/(.)\/$/, '$1');
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-2 overflow-y-auto border-r border-separator bg-surface md:flex">
        <Brand />
        <NavLinks pathname={pathname} />
      </aside>

      <Drawer.Backdrop isOpen={menuOpen} onOpenChange={setMenuOpen}>
        <Drawer.Content placement="left">
          <Drawer.Dialog aria-label="Menu" className="w-64">
            <Drawer.CloseTrigger />
            <Brand />
            <Drawer.Body className="px-0">
              <NavLinks pathname={pathname} onNavigate={() => setMenuOpen(false)} />
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-separator bg-background/80 px-4 backdrop-blur">
          <Button isIconOnly aria-label="Open menu" variant="ghost" className="md:hidden" onPress={() => setMenuOpen(true)}>
            <Menu className="size-5" />
          </Button>
          <div className="flex-1" />
          <ThemeSwitch />
          <UserMenu user={user} />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
