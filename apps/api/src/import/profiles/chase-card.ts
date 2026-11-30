import {
  parseAmountToCents,
  parseDate,
  unescapeHtml,
  type ImportParseError,
  type ImportProfile,
  type ParsedRow,
} from "@budget/shared";
import { checkExactHeader, errorMessage, readCsv } from "./read-csv.js";

const EXPECTED_HEADER = [
  "Transaction Date",
  "Post Date",
  "Description",
  "Category",
  "Type",
  "Amount",
  "Memo",
];

export const chaseCard: ImportProfile = {
  key: "chase_card",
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
      // Type is not validated: the bank may add new values.
      const [txDate, postDate, description, category, , amount, memo] = record as [
        string, string, string, string, string, string, string,
      ];
      try {
        const row: ParsedRow = {
          postedOn: parseDate(postDate, "MM/DD/YYYY"),
          transactionDate: parseDate(txDate, "MM/DD/YYYY"),
          amountCents: parseAmountToCents(amount), // already signed
          payeeRaw: unescapeHtml(description),
        };
        if (category !== "") row.suggestedCategory = category;
        if (memo !== "") row.memoRaw = memo;
        rows.push(row);
      } catch (err) {
        errors.push({ line, message: errorMessage(err) });
      }
    }
    return { rows, errors };
  },
};
