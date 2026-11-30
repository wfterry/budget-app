import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { capitalOneChecking } from "./capital-one-checking.js";
import { getProfile } from "./index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(
  here,
  "../../../../../tests/fixtures/capital_one_checking.csv",
);
const fixture = readFileSync(fixturePath, "utf8");

const HEADER =
  "Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance";

describe("capitalOneChecking", () => {
  it("parses the fixture with zero errors and one row per data line", () => {
    const dataLines = fixture.split(/\r?\n/).filter((l) => l.trim() !== "").length - 1;
    const result = capitalOneChecking.parse(fixture);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(dataLines);
  });

  it("preserves file order (newest first)", () => {
    const { rows } = capitalOneChecking.parse(fixture);
    expect(rows[0]?.postedOn).toBe("2026-11-28");
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1]!.postedOn >= rows[i]!.postedOn).toBe(true);
    }
  });

  it("maps Debit to negative and Credit to positive cents", () => {
    const text = `${HEADER}\n0000,Coffee,11/02/26,Debit,9.00,100.00\n0000,Pay,11/01/26,Credit,450.00,109.00\n`;
    const { rows, errors } = capitalOneChecking.parse(text);
    expect(errors).toEqual([]);
    expect(rows[0]?.amountCents).toBe(-900n);
    expect(rows[1]?.amountCents).toBe(45000n);
    expect(rows[0]?.balanceAfterCents).toBe(10000n);
    expect(rows[0]?.postedOn).toBe("2026-11-02");
    expect(rows[0]?.transactionDate).toBeUndefined();
    expect(rows[0]?.bankReference).toBeUndefined();
    expect(rows[0]?.memoRaw).toBeUndefined();
    expect(rows[0]?.suggestedCategory).toBeUndefined();
  });

  it("keeps the Changed Changed payee unchanged and unescapes HTML", () => {
    const text = `${HEADER}\n0000,Withdrawal from Changed Changed,11/27/26,Debit,16.53,278.07\n0000,AT&amp;T,11/26/26,Debit,1,2\n`;
    const { rows } = capitalOneChecking.parse(text);
    expect(rows[0]?.payeeRaw).toBe("Withdrawal from Changed Changed");
    expect(rows[1]?.payeeRaw).toBe("AT&T");
    expect(fixture).toContain("Changed Changed");
    expect(
      capitalOneChecking.parse(fixture).rows.some((r) => r.payeeRaw.includes("Changed Changed")),
    ).toBe(true);
  });

  it("leaves balance undefined when blank", () => {
    const { rows, errors } = capitalOneChecking.parse(`${HEADER}\n0000,X,11/02/26,Debit,1.00,\n`);
    expect(errors).toEqual([]);
    expect(rows[0]?.balanceAfterCents).toBeUndefined();
  });

  it("reports row errors with line numbers, skips the rows, and does not throw", () => {
    const text = [
      HEADER,
      "0000,Good,11/05/26,Debit,1.00,10.00",
      "0000,Bad date,13/45/26,Debit,1.00,10.00",
      "0000,Bad type,11/03/26,Refund,1.00,10.00",
      "0000,Bad amount,11/02/26,Debit,abc,10.00",
      "0000,Bad balance,11/01/26,Debit,1.00,xyz",
      "0000,Good2,10/31/26,Credit,2.00,12.00",
    ].join("\n");
    let result!: ReturnType<typeof capitalOneChecking.parse>;
    expect(() => {
      result = capitalOneChecking.parse(text);
    }).not.toThrow();
    expect(result.rows.map((r) => r.payeeRaw)).toEqual(["Good", "Good2"]);
    expect(result.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    for (const e of result.errors) expect(e.message.length).toBeGreaterThan(0);
  });

  it("fails the whole file on a wrong header", () => {
    const text = "Date,Description,Amount\n11/01/26,X,1.00\n";
    const result = capitalOneChecking.parse(text);
    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.line).toBe(1);
  });

  it("fails on an empty file", () => {
    const result = capitalOneChecking.parse("");
    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.line).toBe(1);
  });

  it("handles a UTF-8 BOM", () => {
    const result = capitalOneChecking.parse(`\uFEFF${HEADER}\n0000,X,11/02/26,Debit,1.00,2.00\n`);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
  });

  it("is registered under capital_one_checking", () => {
    expect(getProfile("capital_one_checking")).toBe(capitalOneChecking);
    expect(getProfile("nope")).toBeUndefined();
  });
});
