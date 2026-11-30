export interface ParsedRow {
  postedOn: string; // ISO date
  transactionDate?: string; // ISO date, when the file has one
  amountCents: bigint; // signed
  payeeRaw: string; // unescaped
  memoRaw?: string;
  bankReference?: string;
  balanceAfterCents?: bigint;
  suggestedCategory?: string; // bank's own category, suggestion only
}

export interface ImportParseError {
  /** 1-based line number in the source file. */
  line: number;
  message: string;
}

export interface ImportParseResult {
  rows: ParsedRow[];
  errors: ImportParseError[];
}

export interface ImportProfile {
  key: string;
  parse(csvText: string): ImportParseResult;
}
