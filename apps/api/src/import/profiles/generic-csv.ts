import {
  parseAmountToCents,
  parseDate,
  unescapeHtml,
  type ImportParseError,
  type ImportProfile,
  type ParsedRow,
} from "@budget/shared";
import { errorMessage, fileError, readCsv } from "./read-csv.js";

export interface GenericMapping {
  postedOn: string;
  amount: string;
  payee: string;
  date_format: "MM/DD/YY" | "MM/DD/YYYY";
  sign: "signed" | "debit_credit";
  type?: string;
}

/**
 * Built per account from its saved column mapping; not in the fixed-key registry.
 * Never throws at construction: mapping problems (missing column, missing type
 * column in debit_credit mode) surface as a file-level parse error from parse().
 */
export function genericCsvProfile(mapping: GenericMapping): ImportProfile {
  return {
    key: "generic_csv",
    parse(csvText) {
      const read = readCsv(csvText);
      if ("fail" in read) return read.fail;
      const header = read.records[0]?.record;
      if (!header) return fileError("File is empty");

      const debitCredit = mapping.sign === "debit_credit";
      if (debitCredit && !mapping.type) {
        return fileError("Column mapping needs a type column for debit/credit amounts");
      }
      const wanted = [mapping.postedOn, mapping.amount, mapping.payee];
      if (debitCredit) wanted.push(mapping.type!);
      const missing = wanted.filter((name) => !header.includes(name));
      if (missing.length > 0) {
        return fileError(`Column(s) not found in header: ${missing.join(", ")}`);
      }
      const dateIdx = header.indexOf(mapping.postedOn);
      const amountIdx = header.indexOf(mapping.amount);
      const payeeIdx = header.indexOf(mapping.payee);
      const typeIdx = debitCredit ? header.indexOf(mapping.type!) : -1;

      const rows: ParsedRow[] = [];
      const errors: ImportParseError[] = [];
      for (const { record, line } of read.records.slice(1)) {
        if (record.length !== header.length) {
          errors.push({
            line,
            message: `Expected ${header.length} columns but found ${record.length}`,
          });
          continue;
        }
        try {
          const postedOn = parseDate(record[dateIdx]!, mapping.date_format);
          const rawAmount = record[amountIdx]!;
          let amountCents: bigint;
          if (debitCredit) {
            const type = record[typeIdx]!;
            if (type !== "Debit" && type !== "Credit") {
              throw new Error(`Unknown transaction type "${type}"`);
            }
            if (rawAmount.startsWith("-")) {
              throw new Error(`Amount "${rawAmount}" must be unsigned; the type column sets the sign`);
            }
            const cents = parseAmountToCents(rawAmount);
            amountCents = type === "Debit" ? -cents : cents;
          } else {
            amountCents = parseAmountToCents(rawAmount);
          }
          rows.push({ postedOn, amountCents, payeeRaw: unescapeHtml(record[payeeIdx]!) });
        } catch (err) {
          errors.push({ line, message: errorMessage(err) });
        }
      }
      return { rows, errors };
    },
  };
}
