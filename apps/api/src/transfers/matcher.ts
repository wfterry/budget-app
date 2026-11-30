export interface TxRef {
  id: string;
  accountId: string;
  postedOn: string; // YYYY-MM-DD
  amountCents: bigint;
}

export interface PairSuggestion {
  outId: string;
  inId: string;
  daysApart: number; // absolute whole days
  score: number;
}

const MS_PER_DAY = 86_400_000;

function utcDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) / MS_PER_DAY;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function suggestPairs(
  outflows: TxRef[],
  inflows: TxRef[],
  windowDays = 7,
): PairSuggestion[] {
  const candidates: { outId: string; inId: string; daysApart: number }[] = [];
  for (const o of outflows) {
    if (o.amountCents >= 0n) continue;
    const od = utcDay(o.postedOn);
    for (const i of inflows) {
      if (i.amountCents <= 0n) continue;
      if (-o.amountCents !== i.amountCents) continue;
      if (o.accountId === i.accountId) continue;
      const daysApart = Math.abs(utcDay(i.postedOn) - od);
      if (daysApart > windowDays) continue;
      candidates.push({ outId: o.id, inId: i.id, daysApart });
    }
  }

  candidates.sort(
    (a, b) => a.daysApart - b.daysApart || cmp(a.outId, b.outId) || cmp(a.inId, b.inId),
  );

  const usedOut = new Set<string>();
  const usedIn = new Set<string>();
  const result: PairSuggestion[] = [];
  for (const c of candidates) {
    if (usedOut.has(c.outId) || usedIn.has(c.inId)) continue;
    usedOut.add(c.outId);
    usedIn.add(c.inId);
    result.push({ ...c, score: 1 / (1 + c.daysApart) });
  }

  return result.sort((a, b) => a.daysApart - b.daysApart || cmp(a.outId, b.outId));
}
