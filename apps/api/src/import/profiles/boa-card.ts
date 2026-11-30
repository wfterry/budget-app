import {
  parseAmountToCents,
  parseDate,
  unescapeHtml,
  type ImportParseError,
  type ImportProfile,
  type ParsedRow,
} from "@budget/shared";
import { checkExactHeader, errorMessage, readCsv } from "./read-csv.js";

const EXPECTED_HEADER = ["Posted Date", "Reference Number", "Payee", "Address", "Amount"];

export const boaCard: ImportProfile = {
  key: "boa_card",
  parse(csvText) {
    const read = readCsv(csvText);
    if ("fail" in read) return read.fail;
    const bad = checkExactHeader(read.records, EXPECTED_HEADER);
    if (bad) return bad;

    const rows: ParsedRow[] = [];
    const errors: ImportParseError[] = [];
    for (const { record, line } of read.records.slice(1)) {
      if (record.length !== EXPECTED_HEADER.length) {
        errors.push({
          line,
          message: `Expected ${EXPECTED_HEADER.length} columns but found ${record.length}`,
        });
        continue;
      }
      const [date, reference, payee, , amount] = record as [string, string, string, string, string];
      try {
        const row: ParsedRow = {
          postedOn: parseDate(date, "MM/DD/YYYY"),
          amountCents: parseAmountToCents(amount), // already signed
          payeeRaw: unescapeHtml(payee),
        };
        if (reference !== "") row.bankReference = reference;
        rows.push(row);
      } catch (err) {
        errors.push({ line, message: errorMessage(err) });
      }
    }
    return { rows, errors };
  },
};
