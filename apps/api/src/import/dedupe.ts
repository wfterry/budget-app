import { createHash } from "node:crypto";
import { normalizePayee, type ParsedRow } from "@budget/shared";

/**
 * Dedupe keys for imported bank rows (spec §9 "Key rules").
 *
 * Pure: no database access. History is passed in as `ExistingKey[]`.
 *
 * - `baseKey` identifies "the same charge": sha256 of the JSON array
 *   [account, posted date, amount, normalized payee, bank reference].
 * - `occurrence` is the 1-based index of a row among rows in the same file
 *   sharing its baseKey, in file order. Same-day identical charges are real
 *   (two `365 VEND` rows for $2.90 on one day), so they get occurrences 1, 2.
 * - `dedupeKey` = sha256(`${baseKey}|${occurrence}`).
 */

export type AssignedKey = {
  row: ParsedRow;
  baseKey: string;
  occurrence: number;
  dedupeKey: string;
};

/**
 * A key already stored for this account. Precondition: `existing` passed to
 * `classifyAgainstHistory` covers ONLY the account the file is imported into.
 */
export type ExistingKey = { postedOn: string; baseKey: string; occurrence: number };

export type DedupeStatus = "new" | "duplicate";

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * `normalizePayee` is part of the key: its behaviour is frozen for key
 * purposes, since changing it would re-key all stored history.
 * The fields are serialized as a JSON array, so no field content (for example
 * a `|` in payee text or a bank reference) can collide with a separator.
 * This serialization is frozen once keys are persisted.
 */
export function computeBaseKey(accountId: string, row: ParsedRow): string {
  return sha256Hex(
    JSON.stringify([
      accountId,
      row.postedOn,
      row.amountCents.toString(),
      normalizePayee(row.payeeRaw),
      row.bankReference ?? "",
    ]),
  );
}

export function assignDedupeKeys(accountId: string, rows: ParsedRow[]): AssignedKey[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const baseKey = computeBaseKey(accountId, row);
    const occurrence = (seen.get(baseKey) ?? 0) + 1;
    seen.set(baseKey, occurrence);
    return { row, baseKey, occurrence, dedupeKey: sha256Hex(`${baseKey}|${occurrence}`) };
  });
}

/**
 * Classify file rows against already-stored keys for the same account.
 *
 * Statuses, per baseKey:
 * - E = max existing occurrence for the baseKey (0 if none).
 * - A row is `duplicate` iff its occurrence <= E, else `new`.
 *
 * Flags, per day (postedOn), returned as ISO dates, each once, in the order
 * first seen in the file. A day is flagged iff history has at least one entry
 * on that day AND the file's baseKey -> row count map for that day differs
 * from history's baseKey -> max occurrence map for that day, in either
 * direction (a missing or extra baseKey, or a different count). This catches
 * partial-day overlaps. Days with no history and history-only days are never
 * flagged. A flag never changes a status.
 */
export function classifyAgainstHistory(
  fileKeys: AssignedKey[],
  existing: ExistingKey[],
): { statuses: Map<string, DedupeStatus>; flagged: string[] } {
  const maxExisting = new Map<string, number>();
  const historyByDay = new Map<string, Map<string, number>>();
  for (const e of existing) {
    if (e.occurrence > (maxExisting.get(e.baseKey) ?? 0)) maxExisting.set(e.baseKey, e.occurrence);
    let day = historyByDay.get(e.postedOn);
    if (!day) historyByDay.set(e.postedOn, (day = new Map()));
    if (e.occurrence > (day.get(e.baseKey) ?? 0)) day.set(e.baseKey, e.occurrence);
  }

  const statuses = new Map<string, DedupeStatus>();
  const fileByDay = new Map<string, Map<string, number>>();
  for (const k of fileKeys) {
    const e = maxExisting.get(k.baseKey) ?? 0;
    statuses.set(k.dedupeKey, k.occurrence <= e ? "duplicate" : "new");
    let day = fileByDay.get(k.row.postedOn);
    if (!day) fileByDay.set(k.row.postedOn, (day = new Map()));
    day.set(k.baseKey, (day.get(k.baseKey) ?? 0) + 1);
  }

  const flagged: string[] = [];
  for (const [postedOn, fileCounts] of fileByDay) {
    const history = historyByDay.get(postedOn);
    if (history && !sameCounts(fileCounts, history)) flagged.push(postedOn);
  }

  return { statuses, flagged };
}

function sameCounts(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}
