import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { boaCard } from "./boa-card.js";
import { capitalOneChecking } from "./capital-one-checking.js";
import { chaseCard } from "./chase-card.js";
import { genericCsvProfile } from "./generic-csv.js";
import { getProfile } from "./index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name: string) =>
  readFileSync(resolve(here, "../../../../../tests/fixtures", name), "utf8");

const BOA_HEADER = "Posted Date,Reference Number,Payee,Address,Amount";
const CHASE_HEADER = "Transaction Date,Post Date,Description,Category,Type,Amount,Memo";
const CAP_HEADER =
  "Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance";

describe("boaCard", () => {
  it("parses the fixture with no errors", () => {
    const text = fx("boa_card.csv");
    const result = boaCard.parse(text);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(text.split(/\r?\n/).filter((l) => l.trim()).length - 1);
  });

  it("blank Reference Number gives undefined bankReference", () => {
    const { rows } = boaCard.parse(`${BOA_HEADER}\n11/14/2026,   ,"INTEREST",\"\",-77.59\n`);
    expect(rows[0]?.bankReference).toBeUndefined();
    expect(rows[0]?.amountCents).toBe(-7759n);
    expect(rows[0]?.memoRaw).toBeUndefined();
  });

  it("keeps a signed payment positive and trims the reference", () => {
    const { rows } = boaCard.parse(`${BOA_HEADER}\n11/12/2026, 315204 ,PAY &amp; GO,\"\",450.00\n`);
    expect(rows[0]?.amountCents).toBe(45000n);
    expect(rows[0]?.bankReference).toBe("315204");
    expect(rows[0]?.payeeRaw).toBe("PAY & GO");
    expect(rows[0]?.postedOn).toBe("2026-11-12");
  });

  it("tolerates a BOM", () => {
    const text = fx("boa_card.csv");
    expect(boaCard.parse("\uFEFF" + text)).toEqual(boaCard.parse(text));
    expect(boaCard.parse("\uFEFF" + text).rows.length).toBeGreaterThan(0);
  });

  it("wrong header gives one error and no rows", () => {
    const r = boaCard.parse("a,b,c\n1,2,3\n");
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]?.line).toBe(1);
  });
});

describe("chaseCard", () => {
  it("parses both fixtures with no errors", () => {
    for (const f of ["chase_disney_card.csv", "chase_southwest_card.csv"]) {
      const text = fx(f);
      const result = chaseCard.parse(text);
      expect(result.errors).toEqual([]);
      expect(result.rows).toHaveLength(text.split(/\r?\n/).filter((l) => l.trim()).length - 1);
    }
  });

  it("postedOn is Post Date, not Transaction Date", () => {
    const { rows } = chaseCard.parse(fx("chase_disney_card.csv"));
    expect(rows[0]?.postedOn).toBe("2026-11-27");
    expect(rows[0]?.transactionDate).toBe("2026-11-25");
    expect(rows[0]?.suggestedCategory).toBe("Food & Drink");
    expect(rows[0]?.memoRaw).toBeUndefined();
  });

  it("Payment keeps positive amount and blank category is undefined", () => {
    const { rows } = chaseCard.parse(
      `${CHASE_HEADER}\n11/24/2026,11/25/2026,Payment Thank You,,Payment,500.00,\n`,
    );
    expect(rows[0]?.amountCents).toBe(50000n);
    expect(rows[0]?.suggestedCategory).toBeUndefined();
  });

  it("keeps rows with an unknown Type and captures Memo", () => {
    const { rows, errors } = chaseCard.parse(
      `${CHASE_HEADER}\n11/24/2026,11/25/2026,Thing,Misc,Adjustment,-5.00,some memo\n`,
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.memoRaw).toBe("some memo");
  });

  it("reports a bad row with its file line and continues", () => {
    const { rows, errors } = chaseCard.parse(
      `${CHASE_HEADER}\n11/24/2026,bad,X,,Sale,-1.00,\n11/24/2026,11/25/2026,Y,,Sale,-2.00,\n`,
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(2);
    expect(rows).toHaveLength(1);
  });

  it("tolerates a BOM", () => {
    const text = fx("chase_disney_card.csv");
    expect(chaseCard.parse("\uFEFF" + text)).toEqual(chaseCard.parse(text));
    expect(chaseCard.parse("\uFEFF" + text).rows.length).toBeGreaterThan(0);
  });

  it("wrong header gives one error and no rows", () => {
    const r = chaseCard.parse(`${BOA_HEADER}\n11/14/2026,x,y,z,1.00\n`);
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(1);
  });
});

describe("genericCsvProfile", () => {
  const mapping = {
    postedOn: "Date",
    amount: "Amt",
    payee: "Who",
    date_format: "MM/DD/YYYY" as const,
    sign: "debit_credit" as const,
    type: "DC",
  };

  it("parses a debit/credit file", () => {
    const p = genericCsvProfile(mapping);
    expect(p.key).toBe("generic_csv");
    const { rows, errors } = p.parse(
      "Date,Who,DC,Amt\n11/02/2026,Coffee &amp; Co,Debit,9.00\n11/01/2026,Pay,Credit,450.00\n",
    );
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.amountCents)).toEqual([-900n, 45000n]);
    expect(rows[0]?.payeeRaw).toBe("Coffee & Co");
    expect(rows[0]?.postedOn).toBe("2026-11-02");
  });

  it("rejects a negative debit amount and bad type as row errors", () => {
    const p = genericCsvProfile(mapping);
    const { rows, errors } = p.parse(
      "Date,Who,DC,Amt\n11/02/2026,A,Debit,-9.00\n11/02/2026,B,Other,1.00\n11/02/2026,C,Debit,3.00\n",
    );
    expect(rows).toHaveLength(1);
    expect(errors.map((e) => e.line)).toEqual([2, 3]);
  });

  it("signed mode parses amounts as-is with MM/DD/YY", () => {
    const p = genericCsvProfile({
      postedOn: "D", amount: "A", payee: "P", date_format: "MM/DD/YY", sign: "signed",
    });
    const { rows } = p.parse("D,A,P\n11/02/26,-9.00,X\n11/03/26,4.50,Y\n");
    expect(rows.map((r) => r.amountCents)).toEqual([-900n, 450n]);
  });

  it("a missing mapped column is a whole-file error", () => {
    const p = genericCsvProfile(mapping);
    const r = p.parse("Date,Who,Amt\n11/02/2026,A,1.00\n");
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]?.line).toBe(1);
  });

  it("debit_credit without a type column is a whole-file error", () => {
    const p = genericCsvProfile({ ...mapping, type: undefined });
    const r = p.parse("Date,Who,DC,Amt\n11/02/2026,A,Debit,1.00\n");
    expect(r.rows).toEqual([]);
    expect(r.errors).toHaveLength(1);
  });
});

describe("capitalOneChecking sign guard and BOM", () => {
  it("rejects a leading minus on the unsigned amount as a row error", () => {
    const { rows, errors } = capitalOneChecking.parse(
      `${CAP_HEADER}\n0000,Bad,11/02/26,Debit,-9.00,100.00\n0000,Good,11/02/26,Debit,9.00,100.00\n`,
    );
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(2);
    expect(errors[0]?.message).toMatch(/negative|unsigned|-/i);
  });

  it("still strips a UTF-8 BOM", () => {
    const { rows, errors } = capitalOneChecking.parse(
      `\uFEFF${CAP_HEADER}\n0000,Coffee,11/02/26,Debit,9.00,100.00\n`,
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
  });
});

describe("registry", () => {
  it("returns the fixed profiles only", () => {
    expect(getProfile("boa_card")).toBe(boaCard);
    expect(getProfile("chase_card")).toBe(chaseCard);
    expect(getProfile("capital_one_checking")).toBe(capitalOneChecking);
    expect(getProfile("generic_csv")).toBeUndefined();
    expect(getProfile("toString")).toBeUndefined();
  });
});
