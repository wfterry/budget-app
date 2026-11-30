'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Button, Dropdown, Label, type Selection } from '@heroui/react';
import { Monitor, Moon, Sun } from 'lucide-react';

const OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
] as const;

export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known in the browser; render nothing until then to avoid a mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="size-9" />;

  const current = OPTIONS.find((o) => o.id === theme) ?? OPTIONS[2];
  const Icon = current.icon;

  return (
    <Dropdown>
      <Button isIconOnly aria-label="Theme" variant="ghost">
        <Icon className="size-5" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label="Theme"
          selectionMode="single"
          selectedKeys={new Set([current.id])}
          onSelectionChange={(keys: Selection) => {
            const [key] = keys === 'all' ? [] : [...keys];
            if (key) setTheme(String(key));
          }}
        >
          {OPTIONS.map(({ id, label, icon: ItemIcon }) => (
            <Dropdown.Item key={id} id={id} textValue={label}>
              <ItemIcon className="size-4 shrink-0 text-muted" />
              <Label>{label}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
