import {
  parseAmountToCents,
  parseDate,
  unescapeHtml,
  type ImportParseError,
  type ImportProfile,
  type ParsedRow,
} from "@budget/shared";
import { errorMessage, fileError, readCsv } from "./read-csv.js";

const EXPECTED_HEADER = [
  "Account Number",
  "Transaction Description",
  "Transaction Date",
  "Transaction Type",
  "Transaction Amount",
  "Balance",
];

export const capitalOneChecking: ImportProfile = {
  key: "capital_one_checking",
  parse(csvText) {
    const rows: ParsedRow[] = [];
    const errors: ImportParseError[] = [];
    const read = readCsv(csvText);
    if ("fail" in read) return read.fail;
    const records = read.records;

    const header = records[0]?.record;
    if (
      !header ||
      header.length !== EXPECTED_HEADER.length ||
      !EXPECTED_HEADER.every((h, i) => header[i] === h)
    ) {
      return fileError(
        header ? `Unexpected header; expected: ${EXPECTED_HEADER.join(", ")}` : "File is empty",
      );
    }

    for (const { record, line } of records.slice(1)) {
      if (record.length !== EXPECTED_HEADER.length) {
        errors.push({
          line,
          message: `Expected ${EXPECTED_HEADER.length} columns but found ${record.length}`,
        });
        continue;
      }
      const [, description, date, type, amount, balance] = record as [
        string, string, string, string, string, string,
      ];
      try {
        const postedOn = parseDate(date, "MM/DD/YY");
        if (type !== "Debit" && type !== "Credit") {
          throw new Error(`Unknown transaction type "${type}"`);
        }
        if (amount.startsWith("-")) {
          throw new Error(`Amount "${amount}" must be unsigned; the transaction type sets the sign`);
        }
        const cents = parseAmountToCents(amount);
        const row: ParsedRow = {
          postedOn,
          amountCents: type === "Debit" ? -cents : cents,
          payeeRaw: unescapeHtml(description),
        };
        if (balance !== "") row.balanceAfterCents = parseAmountToCents(balance);
        rows.push(row);
      } catch (err) {
        errors.push({ line, message: errorMessage(err) });
      }
    }
    return { rows, errors };
  },
};
