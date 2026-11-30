import { describe, expect, it } from "vitest";
import {
  normalizePayee,
  parseAmountToCents,
  parseDate,
  unescapeHtml,
} from "./normalize.js";

describe("parseAmountToCents", () => {
  it("parses spec values", () => {
    expect(parseAmountToCents("4470.9")).toBe(447090n);
    expect(parseAmountToCents("-2.90")).toBe(-290n);
    expect(parseAmountToCents("1,500.00")).toBe(150000n);
    expect(parseAmountToCents("-2.9")).toBe(-290n);
  });
  it("handles integers, plus sign, whitespace, and sub-dollar", () => {
    expect(parseAmountToCents("5")).toBe(500n);
    expect(parseAmountToCents("+5.01")).toBe(501n);
    expect(parseAmountToCents(" 0.05 ")).toBe(5n);
    expect(parseAmountToCents("-0.05")).toBe(-5n);
    expect(parseAmountToCents("-0.00")).toBe(0n);
    expect(parseAmountToCents("1,500,000.5")).toBe(150000050n);
  });
  it("is exact for large values", () => {
    expect(parseAmountToCents("90071992547409.93")).toBe(9007199254740993n);
  });
  it("rejects bad input", () => {
    expect(() => parseAmountToCents("")).toThrow();
    expect(() => parseAmountToCents("  ")).toThrow();
    expect(() => parseAmountToCents("1.2.3")).toThrow();
    expect(() => parseAmountToCents("abc")).toThrow();
    expect(() => parseAmountToCents("1.234")).toThrow();
    expect(() => parseAmountToCents("-")).toThrow();
    expect(() => parseAmountToCents("$5")).toThrow();
    expect(() => parseAmountToCents("1.")).toThrow();
    expect(() => parseAmountToCents("1,2.00")).toThrow();
    expect(() => parseAmountToCents(",500")).toThrow();
    expect(() => parseAmountToCents(".50")).toThrow();
    expect(() => parseAmountToCents("1234,567")).toThrow();
  });
});

describe("parseDate", () => {
  it("parses two-digit years into 2000-2099", () => {
    expect(parseDate("11/28/26", "MM/DD/YY")).toBe("2026-11-28");
    expect(parseDate("01/02/99", "MM/DD/YY")).toBe("2099-01-02");
  });
  it("parses four-digit years", () => {
    expect(parseDate("12/31/1999", "MM/DD/YYYY")).toBe("1999-12-31");
    expect(parseDate("2/9/2024", "MM/DD/YYYY")).toBe("2024-02-09");
  });
  it("accepts leap day only in leap years", () => {
    expect(parseDate("02/29/24", "MM/DD/YY")).toBe("2024-02-29");
    expect(() => parseDate("02/29/25", "MM/DD/YY")).toThrow();
    expect(parseDate("02/29/2028", "MM/DD/YYYY")).toBe("2028-02-29");
    expect(() => parseDate("02/29/2100", "MM/DD/YYYY")).toThrow();
  });
  it("rejects impossible dates", () => {
    expect(() => parseDate("02/30/26", "MM/DD/YY")).toThrow();
    expect(() => parseDate("00/10/26", "MM/DD/YY")).toThrow();
    expect(() => parseDate("13/10/26", "MM/DD/YY")).toThrow();
    expect(() => parseDate("10/00/26", "MM/DD/YY")).toThrow();
    expect(() => parseDate("10/32/26", "MM/DD/YY")).toThrow();
    expect(() => parseDate("04/31/2026", "MM/DD/YYYY")).toThrow();
  });
  it("rejects wrong shape for format", () => {
    expect(() => parseDate("11/28/2026", "MM/DD/YY")).toThrow();
    expect(() => parseDate("11/28/26", "MM/DD/YYYY")).toThrow();
    expect(() => parseDate("garbage", "MM/DD/YY")).toThrow();
  });
});

describe("unescapeHtml", () => {
  it("decodes entities and trims", () => {
    expect(unescapeHtml("BARNES &amp; NOBLE")).toBe("BARNES & NOBLE");
    expect(unescapeHtml("  a&lt;b&gt;c &quot;d&quot; e&#39;f&nbsp;g  ")).toBe(
      "a<b>c \"d\" e'f g",
    );
  });
  it("decodes &amp; last", () => {
    expect(unescapeHtml("&amp;lt;")).toBe("&lt;");
    expect(unescapeHtml("&amp;amp;nbsp;")).toBe("&amp;nbsp;");
  });
});

describe("normalizePayee", () => {
  it("trims, collapses whitespace, uppercases", () => {
    expect(normalizePayee("  amazon   mktpl ")).toBe("AMAZON MKTPL");
    expect(normalizePayee("a.b-c\t d")).toBe("A.B-C D");
  });
});
