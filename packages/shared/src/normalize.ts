/**
 * Parse a money string into exact integer cents. No floating point is used:
 * the whole and fractional parts are parsed as separate digit strings.
 */
export function parseAmountToCents(text: string): bigint {
  const raw = text.trim();
  if (raw === "") {
    throw new Error("Cannot parse amount: input is empty");
  }
  const match = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) {
    throw new Error(`Cannot parse amount: "${text}"`);
  }
  const sign = match[1] ?? "";
  const whole = (match[2] ?? "").replace(/,/g, "");
  const frac = (match[3] ?? "").padEnd(2, "0");
  const cents = BigInt(whole) * 100n + BigInt(frac);
  return sign === "-" ? -cents : cents;
}

/** Parse a US-style date into ISO YYYY-MM-DD, rejecting impossible dates. */
export function parseDate(
  text: string,
  format: "MM/DD/YYYY" | "MM/DD/YY",
): string {
  const yearDigits = format === "MM/DD/YYYY" ? 4 : 2;
  const re = new RegExp(`^(\\d{1,2})/(\\d{1,2})/(\\d{${yearDigits}})$`);
  const match = re.exec(text.trim());
  if (!match) {
    throw new Error(`Cannot parse date "${text}" as ${format}`);
  }
  const month = Number(match[1]);
  const day = Number(match[2]);
  const yearNum = Number(match[3]);
  const year = yearDigits === 2 ? 2000 + yearNum : yearNum;

  const check = new Date(Date.UTC(2000, month - 1, day));
  check.setUTCFullYear(year);
  if (
    month < 1 ||
    month > 12 ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${text}"`);
  }
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Decode a fixed set of HTML entities (`&amp;` last) and trim. */
export function unescapeHtml(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** Normalize a payee for dedupe: trim, collapse whitespace, uppercase. */
export function normalizePayee(text: string): string {
  return text.trim().replace(/\s+/g, " ").toUpperCase();
}
