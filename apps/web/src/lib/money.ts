/** Format a decimal-string cents amount as dollars using BigInt only (never Number). */
export function formatCents(cents: string): string {
  if (!/^-?\d+$/.test(cents)) return cents;
  const n = BigInt(cents);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const dollars = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rem = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}$${dollars}.${rem}`;
}

/** Parse a decimal dollar string ("12.5", "-3") to a cents string. Blank -> null; invalid -> undefined. */
export function dollarsToCents(input: string): string | null | undefined {
  const t = input.trim();
  if (t === '') return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return undefined;
  const cents = BigInt(m[2]! + (m[3] ?? '').padEnd(2, '0'));
  return ((m[1] ? -cents : cents)).toString();
}

/** Inverse of dollarsToCents for form display (plain decimal, no symbol). */
export function centsToDollars(cents: string | null): string {
  if (cents == null) return '';
  return formatCents(cents).replace(/[$,]/g, '');
}

/** Parse non-negative dollars ("12", "12.5") to a digits-only cents string. Invalid, blank or negative -> undefined. */
export function dollarsToDigitCents(input: string): string | undefined {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) return undefined;
  return BigInt(m[1]! + (m[2] ?? '').padEnd(2, '0')).toString();
}
