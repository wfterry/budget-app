import { parse, type Options } from "csv-parse/sync";
import type { ImportParseError, ImportParseResult } from "@budget/shared";

export interface CsvRecord {
  record: string[];
  /** 1-based file line the record ends on (header is line 1). */
  line: number;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Parse CSV text (BOM tolerated). Returns records, or a whole-file error result. */
export function readCsv(csvText: string): { records: CsvRecord[] } | { fail: ImportParseResult } {
  const text = csvText.charAt(0) === "\uFEFF" ? csvText.slice(1) : csvText;
  try {
    const options: Options = {
      info: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    };
    const raw = parse(text, options) as unknown as { record: string[]; info: { lines: number } }[];
    return { records: raw.map((r) => ({ record: r.record, line: r.info.lines })) };
  } catch (err) {
    return { fail: fileError(`Cannot read CSV: ${errorMessage(err)}`) };
  }
}

export function fileError(message: string): ImportParseResult {
  return { rows: [], errors: [{ line: 1, message }] };
}

export function checkExactHeader(
  records: CsvRecord[],
  expected: readonly string[],
): ImportParseResult | undefined {
  const header = records[0]?.record;
  if (!header) return fileError("File is empty");
  if (header.length !== expected.length || !expected.every((h, i) => header[i] === h)) {
    return fileError(`Unexpected header; expected: ${expected.join(", ")}`);
  }
  return undefined;
}

export type { ImportParseError };
