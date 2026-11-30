'use client';

import type { ReactNode } from 'react';
import {
  Alert,
  Card,
  Checkbox,
  Input,
  Label,
  ListBox,
  Select,
  TextField,
  type Key,
} from '@heroui/react';

/** Page title row: heading on the left, optional actions on the right. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-end gap-3">{actions}</div>}
    </div>
  );
}

export function ErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert status="danger" role="alert" className="mb-4">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description>{message}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

/** A card with an optional heading, used for every content block. */
export function Panel({
  title,
  actions,
  children,
  className = '',
  'aria-label': ariaLabel,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <Card className={`mb-6 ${className}`} role={ariaLabel ? 'region' : undefined} aria-label={ariaLabel}>
      {(title || actions) && (
        <Card.Header className="flex flex-row items-center justify-between gap-2">
          {title && <Card.Title className="text-base font-semibold">{title}</Card.Title>}
          {actions}
        </Card.Header>
      )}
      <Card.Content>{children}</Card.Content>
    </Card>
  );
}

export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password' | 'number' | 'month';
  isRequired?: boolean;
  placeholder?: string;
  inputMode?: 'decimal' | 'numeric' | 'text';
  pattern?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  /** Hide the visible label but keep it as the accessible name (e.g. inside a table row). */
  hideLabel?: boolean;
  className?: string;
  /** 'secondary' (default) suits fields inside cards; 'primary' suits fields on the page background. */
  variant?: 'primary' | 'secondary';
}

export function Field({ label, value, onChange, type = 'text', isRequired, placeholder, inputMode, pattern, maxLength, min, max, hideLabel, className, variant = 'secondary' }: FieldProps) {
  return (
    <TextField
      className={className ?? 'w-full'}
      value={value}
      onChange={onChange}
      type={type}
      isRequired={isRequired}
      aria-label={hideLabel ? label : undefined}
    >
      {!hideLabel && <Label>{label}</Label>}
      <Input variant={variant} placeholder={placeholder} inputMode={inputMode} pattern={pattern} maxLength={maxLength} min={min} max={max} />
    </TextField>
  );
}

export interface Option {
  value: string;
  label: string;
}

// React Aria keys cannot be empty strings, so "no value" options use this key internally.
const EMPTY_KEY = '__empty__';
const toKey = (v: string) => (v === '' ? EMPTY_KEY : v);
const fromKey = (k: Key | null) => (k == null || k === EMPTY_KEY ? '' : String(k));

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  hideLabel,
  isDisabled,
  className,
  variant = 'secondary',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  hideLabel?: boolean;
  isDisabled?: boolean;
  className?: string;
  variant?: 'primary' | 'secondary';
}) {
  return (
    <Select
      variant={variant}
      className={className ?? 'w-full'}
      placeholder={placeholder ?? 'Select…'}
      value={options.some((o) => o.value === value) ? toKey(value) : null}
      onChange={(k) => onChange(fromKey(k as Key | null))}
      aria-label={hideLabel ? label : undefined}
      isDisabled={isDisabled}
    >
      {!hideLabel && <Label>{label}</Label>}
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={toKey(o.value)} id={toKey(o.value)} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export function CheckboxField({ label, isSelected, onChange }: { label: string; isSelected: boolean; onChange: (v: boolean) => void }) {
  return (
    <Checkbox variant="secondary" isSelected={isSelected} onChange={onChange}>
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        {label}
      </Checkbox.Content>
    </Checkbox>
  );
}

