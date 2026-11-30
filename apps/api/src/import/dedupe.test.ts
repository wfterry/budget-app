import { createHash } from "node:crypto";
import type { ParsedRow } from "@budget/shared";
import { describe, expect, it } from "vitest";
import {
  assignDedupeKeys,
  classifyAgainstHistory,
  type AssignedKey,
  type ExistingKey,
} from "./dedupe.js";

const ACCOUNT = "acct-1";

function row(overrides: Partial<ParsedRow> = {}): ParsedRow {
  return {
    postedOn: "2026-11-25",
    amountCents: -290n,
    payeeRaw: "365 VEND",
    ...overrides,
  };
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function toExisting(keys: AssignedKey[]): ExistingKey[] {
  return keys.map((k) => ({
    postedOn: k.row.postedOn,
    baseKey: k.baseKey,
    occurrence: k.occurrence,
  }));
}

/** ISO date `n` days after 2026-09-01. */
function day(n: number): string {
  const d = new Date(Date.UTC(2026, 8, 1 + n));
  return d.toISOString().slice(0, 10);
}

/** One distinct row per day, plus two identical `365 VEND` rows on every 5th day. */
function rowsForDays(from: number, to: number): ParsedRow[] {
  const rows: ParsedRow[] = [];
  for (let n = from; n < to; n++) {
    rows.push(row({ postedOn: day(n), amountCents: BigInt(-(1000 + n)), payeeRaw: `SHOP ${n}` }));
    if (n % 5 === 0) {
      rows.push(row({ postedOn: day(n) }));
      rows.push(row({ postedOn: day(n) }));
    }
  }
  return rows;
}

describe("assignDedupeKeys", () => {
  it("returns an empty array for empty input", () => {
    expect(assignDedupeKeys(ACCOUNT, [])).toEqual([]);
  });

  it("computes baseKey and dedupeKey from the documented formula", () => {
    const r = row({ bankReference: "REF9" });
    const [k] = assignDedupeKeys(ACCOUNT, [r]);
    const expectedBase = sha256(JSON.stringify([ACCOUNT, "2026-11-25", "-290", "365 VEND", "REF9"]));
    expect(k.row).toBe(r);
    expect(k.baseKey).toBe(expectedBase);
    expect(k.occurrence).toBe(1);
    expect(k.dedupeKey).toBe(sha256(`${expectedBase}|1`));
  });

  it("uses an empty string when bankReference is absent", () => {
    const [k] = assignDedupeKeys(ACCOUNT, [row()]);
    expect(k.baseKey).toBe(sha256(JSON.stringify([ACCOUNT, "2026-11-25", "-290", "365 VEND", ""])));
  });

  it("gives two identical same-day 365 VEND rows occurrences 1 and 2 with different dedupeKeys", () => {
    const keys = assignDedupeKeys(ACCOUNT, [row(), row()]);
    expect(keys.map((k) => k.occurrence)).toEqual([1, 2]);
    expect(keys[0].baseKey).toBe(keys[1].baseKey);
    expect(keys[0].dedupeKey).not.toBe(keys[1].dedupeKey);
  });

  it("counts occurrence per baseKey in file order, independent of interleaving", () => {
    const keys = assignDedupeKeys(ACCOUNT, [
      row(),
      row({ payeeRaw: "OTHER" }),
      row(),
      row({ payeeRaw: "OTHER" }),
      row(),
    ]);
    expect(keys.map((k) => k.occurrence)).toEqual([1, 1, 2, 2, 3]);
  });

  it("gives a row with a different bankReference a different baseKey", () => {
    const [a, b] = assignDedupeKeys(ACCOUNT, [
      row({ bankReference: "A1" }),
      row({ bankReference: "B2" }),
    ]);
    expect(a.baseKey).not.toBe(b.baseKey);
    expect(a.occurrence).toBe(1);
    expect(b.occurrence).toBe(1);
  });

  it("normalizes the payee so spacing and case do not change the baseKey", () => {
    const [a, b] = assignDedupeKeys(ACCOUNT, [
      row({ payeeRaw: "AMAZON  MKTPL" }),
      row({ payeeRaw: "amazon mktpl" }),
    ]);
    expect(a.baseKey).toBe(b.baseKey);
    expect(b.occurrence).toBe(2);
  });

  it("does not collide when a separator character moves between fields", () => {
    const [a] = assignDedupeKeys(ACCOUNT, [row({ payeeRaw: "A|B", bankReference: "C" })]);
    const [b] = assignDedupeKeys(ACCOUNT, [row({ payeeRaw: "A", bankReference: "B|C" })]);
    expect(a.baseKey).not.toBe(b.baseKey);
  });

  it("gives a different account id a different baseKey", () => {
    const [a] = assignDedupeKeys("acct-1", [row()]);
    const [b] = assignDedupeKeys("acct-2", [row()]);
    expect(a.baseKey).not.toBe(b.baseKey);
  });

  it("distinguishes rows by date and amount", () => {
    const [base] = assignDedupeKeys(ACCOUNT, [row()]);
    const [otherDay] = assignDedupeKeys(ACCOUNT, [row({ postedOn: "2026-11-26" })]);
    const [otherAmt] = assignDedupeKeys(ACCOUNT, [row({ amountCents: -291n })]);
    expect(otherDay.baseKey).not.toBe(base.baseKey);
    expect(otherAmt.baseKey).not.toBe(base.baseKey);
  });
});

describe("classifyAgainstHistory", () => {
  it("marks both identical same-day rows new when history is empty, with nothing flagged", () => {
    const keys = assignDedupeKeys(ACCOUNT, [row(), row()]);
    const { statuses, flagged } = classifyAgainstHistory(keys, []);
    expect(statuses.get(keys[0].dedupeKey)).toBe("new");
    expect(statuses.get(keys[1].dedupeKey)).toBe("new");
    expect(statuses.size).toBe(2);
    expect(flagged).toEqual([]);
  });

  it("marks re-imported rows duplicate against their own keys, with nothing flagged", () => {
    const keys = assignDedupeKeys(ACCOUNT, [row(), row()]);
    const again = assignDedupeKeys(ACCOUNT, [row(), row()]);
    const { statuses, flagged } = classifyAgainstHistory(again, toExisting(keys));
    expect(statuses.get(again[0].dedupeKey)).toBe("duplicate");
    expect(statuses.get(again[1].dedupeKey)).toBe("duplicate");
    expect(flagged).toEqual([]);
  });

  it("dedupes the 30-day overlap of a 60-day file and marks the rest new", () => {
    const earlier = assignDedupeKeys(ACCOUNT, rowsForDays(0, 30));
    const later = assignDedupeKeys(ACCOUNT, rowsForDays(0, 60));
    const cutoff = day(30);

    const { statuses, flagged } = classifyAgainstHistory(later, toExisting(earlier));

    expect(flagged).toEqual([]);
    expect(statuses.size).toBe(later.length);
    let dupes = 0;
    let fresh = 0;
    for (const k of later) {
      const expected = k.row.postedOn < cutoff ? "duplicate" : "new";
      expect(statuses.get(k.dedupeKey)).toBe(expected);
      if (expected === "duplicate") dupes++;
      else fresh++;
    }
    expect(dupes).toBe(earlier.length);
    expect(fresh).toBe(later.length - earlier.length);
  });

  it("flags a day where the file has one 365 VEND and history has two (F < E); the row is duplicate", () => {
    const history = assignDedupeKeys(ACCOUNT, [row(), row()]);
    const file = assignDedupeKeys(ACCOUNT, [row()]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(flagged).toEqual(["2026-11-25"]);
    expect(statuses.get(file[0].dedupeKey)).toBe("duplicate");
  });

  it("flags a day where the file has more identical rows than history (F > E); extra rows are new", () => {
    const history = assignDedupeKeys(ACCOUNT, [row()]);
    const file = assignDedupeKeys(ACCOUNT, [row(), row(), row()]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(flagged).toEqual(["2026-11-25"]);
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual(["duplicate", "new", "new"]);
  });

  it("lists a flagged day only once and leaves matching and history-free days unflagged", () => {
    const history = assignDedupeKeys(ACCOUNT, [
      row(),
      row(),
      row(),
      row({ payeeRaw: "COFFEE", postedOn: "2026-11-26" }),
    ]);
    const file = assignDedupeKeys(ACCOUNT, [
      row(),
      row(),
      row({ payeeRaw: "COFFEE", postedOn: "2026-11-26" }),
      row({ payeeRaw: "NEW SHOP", postedOn: "2026-11-27" }),
    ]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(flagged).toEqual(["2026-11-25"]);
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual([
      "duplicate",
      "duplicate",
      "duplicate",
      "new",
    ]);
  });

  it("uses the max existing occurrence even when existing entries are unordered or sparse", () => {
    const file = assignDedupeKeys(ACCOUNT, [row(), row(), row()]);
    const base = file[0].baseKey;
    const existing: ExistingKey[] = [
      { postedOn: "2026-11-25", baseKey: base, occurrence: 2 },
      { postedOn: "2026-11-25", baseKey: base, occurrence: 1 },
    ];
    const { statuses, flagged } = classifyAgainstHistory(file, existing);
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual(["duplicate", "duplicate", "new"]);
    expect(flagged).toEqual(["2026-11-25"]);
  });

  it("ignores history on a different day: row is new, nothing flagged", () => {
    const file = assignDedupeKeys(ACCOUNT, [row()]);
    const other = assignDedupeKeys(ACCOUNT, [row({ postedOn: "2026-11-20" })]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(other));
    expect(statuses.get(file[0].dedupeKey)).toBe("new");
    expect(flagged).toEqual([]);
  });

  it("flags a partial day: history has A and B, file has A; A is duplicate", () => {
    const history = assignDedupeKeys(ACCOUNT, [row(), row({ payeeRaw: "B SHOP" })]);
    const file = assignDedupeKeys(ACCOUNT, [row()]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(statuses.get(file[0].dedupeKey)).toBe("duplicate");
    expect(flagged).toEqual(["2026-11-25"]);
  });

  it("flags a day where the file adds a row: history has A, file has A and C; C is new", () => {
    const history = assignDedupeKeys(ACCOUNT, [row()]);
    const file = assignDedupeKeys(ACCOUNT, [row(), row({ payeeRaw: "C SHOP" })]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual(["duplicate", "new"]);
    expect(flagged).toEqual(["2026-11-25"]);
  });

  it("does not flag a file day with no history", () => {
    const history = assignDedupeKeys(ACCOUNT, [row()]);
    const file = assignDedupeKeys(ACCOUNT, [
      row(),
      row({ postedOn: "2026-11-26" }),
      row({ postedOn: "2026-11-26", payeeRaw: "OTHER" }),
    ]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual(["duplicate", "new", "new"]);
    expect(flagged).toEqual([]);
  });

  it("does not flag a history-only day the file lacks", () => {
    const history = assignDedupeKeys(ACCOUNT, [
      row(),
      row({ postedOn: "2026-11-24", payeeRaw: "GONE" }),
      row({ postedOn: "2026-11-24", payeeRaw: "GONE TOO" }),
    ]);
    const file = assignDedupeKeys(ACCOUNT, [row()]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(statuses.get(file[0].dedupeKey)).toBe("duplicate");
    expect(flagged).toEqual([]);
  });

  it("lists two mismatched days each once, in file order", () => {
    const history = assignDedupeKeys(ACCOUNT, [
      row({ postedOn: "2026-11-26" }),
      row({ postedOn: "2026-11-26", payeeRaw: "X" }),
      row({ postedOn: "2026-11-25" }),
    ]);
    const file = assignDedupeKeys(ACCOUNT, [
      row({ postedOn: "2026-11-25" }),
      row({ postedOn: "2026-11-25" }),
      row({ postedOn: "2026-11-25", payeeRaw: "Y" }),
      row({ postedOn: "2026-11-26" }),
      row({ postedOn: "2026-11-25", payeeRaw: "Z" }),
    ]);
    const { statuses, flagged } = classifyAgainstHistory(file, toExisting(history));
    expect(flagged).toEqual(["2026-11-25", "2026-11-26"]);
    expect(file.map((k) => statuses.get(k.dedupeKey))).toEqual([
      "duplicate",
      "new",
      "new",
      "duplicate",
      "new",
    ]);
  });

  it("returns empty results for an empty file", () => {
    const { statuses, flagged } = classifyAgainstHistory([], [
      { postedOn: "2026-11-25", baseKey: "x", occurrence: 1 },
    ]);
    expect(statuses.size).toBe(0);
    expect(flagged).toEqual([]);
  });
});
