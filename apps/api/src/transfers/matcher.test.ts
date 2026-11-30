import { describe, expect, it } from 'vitest';
import { suggestPairs, type TxRef } from './matcher.js';

const tx = (id: string, accountId: string, postedOn: string, cents: bigint): TxRef => ({
  id,
  accountId,
  postedOn,
  amountCents: cents,
});

describe('suggestPairs', () => {
  it('matches a card payment with posting lag (3 days)', () => {
    const out = [tx('o1', 'checking', '2026-11-16', -60000n)];
    const inn = [tx('i1', 'southwest', '2026-11-13', 60000n)];
    const res = suggestPairs(out, inn);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ outId: 'o1', inId: 'i1', daysApart: 3 });
  });

  it('matches Disney payment one day apart', () => {
    const res = suggestPairs(
      [tx('o1', 'checking', '2026-11-18', -50000n)],
      [tx('i1', 'disney', '2026-11-17', 50000n)],
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ outId: 'o1', inId: 'i1', daysApart: 1 });
  });

  it('matches same-day transfer with daysApart 0 and score 1', () => {
    const res = suggestPairs(
      [tx('o1', 'checking', '2026-11-12', -45000n)],
      [tx('i1', 'boa', '2026-11-12', 45000n)],
    );
    expect(res).toEqual([{ outId: 'o1', inId: 'i1', daysApart: 0, score: 1 }]);
  });

  it('points at Disney, not Southwest, when only Disney is within the window', () => {
    const out = [tx('o1', 'checking', '2026-11-16', -100000n)];
    const inn = [
      tx('swa', 'southwest', '2026-11-30', 100000n),
      tx('dis', 'disney', '2026-11-17', 100000n),
    ];
    const res = suggestPairs(out, inn);
    expect(res).toHaveLength(1);
    expect(res[0]!.inId).toBe('dis');
  });

  it('suggests nothing when 17 days apart', () => {
    const res = suggestPairs(
      [tx('o1', 'checking', '2026-11-30', -60000n)],
      [tx('i1', 'southwest', '2026-11-13', 60000n)],
    );
    expect(res).toEqual([]);
  });

  it('uses each transaction at most once: closer date wins', () => {
    const out = [
      tx('o1', 'checking', '2026-11-10', -1000n),
      tx('o2', 'checking', '2026-11-14', -1000n),
    ];
    const inn = [tx('i1', 'card', '2026-11-13', 1000n)];
    const res = suggestPairs(out, inn);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ outId: 'o2', inId: 'i1', daysApart: 1 });
  });

  it('breaks ties by outId', () => {
    const out = [
      tx('o2', 'checking', '2026-11-14', -1000n),
      tx('o1', 'checking', '2026-11-12', -1000n),
    ];
    const inn = [tx('i1', 'card', '2026-11-13', 1000n)];
    const res = suggestPairs(out, inn);
    expect(res).toHaveLength(1);
    expect(res[0]!.outId).toBe('o1');
  });

  it('never pairs within the same account', () => {
    const res = suggestPairs(
      [tx('o1', 'a', '2026-11-12', -1000n)],
      [tx('i1', 'a', '2026-11-12', 1000n)],
    );
    expect(res).toEqual([]);
  });

  it('returns [] for empty input', () => {
    expect(suggestPairs([], [])).toEqual([]);
    expect(suggestPairs([tx('o1', 'a', '2026-11-12', -1n)], [])).toEqual([]);
  });

  it('respects a custom window and the default of 7 days', () => {
    const o = [tx('o1', 'a', '2026-11-20', -1000n)];
    const i = [tx('i1', 'b', '2026-11-13', 1000n)];
    expect(suggestPairs(o, i)).toHaveLength(1);
    expect(suggestPairs(o, i, 6)).toEqual([]);
  });

  it('sorts output by daysApart then outId', () => {
    const out = [
      tx('o2', 'a', '2026-11-12', -200n),
      tx('o1', 'a', '2026-11-12', -100n),
      tx('o3', 'a', '2026-11-12', -300n),
    ];
    const inn = [
      tx('i1', 'b', '2026-11-12', 100n),
      tx('i2', 'b', '2026-11-12', 200n),
      tx('i3', 'b', '2026-11-14', 300n),
    ];
    const res = suggestPairs(out, inn);
    expect(res.map((r) => r.outId)).toEqual(['o1', 'o2', 'o3']);
  });

  it('does not mutate inputs', () => {
    const out = [tx('o2', 'a', '2026-11-12', -100n), tx('o1', 'a', '2026-11-12', -100n)];
    const inn = [tx('i1', 'b', '2026-11-12', 100n)];
    const so = structuredClone(out);
    const si = structuredClone(inn);
    suggestPairs(out, inn);
    expect(out).toEqual(so);
    expect(inn).toEqual(si);
  });

  it('picks the closer in-window inflow when two cards compete', () => {
    const res = suggestPairs(
      [tx('o1', 'checking', '2026-11-16', -100000n)],
      [
        tx('swa', 'southwest', '2026-11-13', 100000n),
        tx('dis', 'disney', '2026-11-17', 100000n),
      ],
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ outId: 'o1', inId: 'dis', daysApart: 1 });
    expect(res.some((r) => r.inId === 'swa')).toBe(false);
  });

  it('rejects wrong signs', () => {
    expect(
      suggestPairs(
        [tx('o1', 'a', '2026-11-12', 60000n)],
        [tx('i1', 'b', '2026-11-12', -60000n)],
      ),
    ).toEqual([]);
  });

  it('rejects zero amounts', () => {
    expect(
      suggestPairs([tx('o1', 'a', '2026-11-12', 0n)], [tx('i1', 'b', '2026-11-12', 0n)]),
    ).toEqual([]);
  });

  it('scores 0.5 at one day apart', () => {
    const res = suggestPairs(
      [tx('o1', 'a', '2026-11-12', -100n)],
      [tx('i1', 'b', '2026-11-13', 100n)],
    );
    expect(res[0]!.score).toBe(0.5);
  });

  it('excludes an 8-day gap with the default window', () => {
    expect(
      suggestPairs(
        [tx('o1', 'a', '2026-11-20', -100n)],
        [tx('i1', 'b', '2026-11-12', 100n)],
      ),
    ).toEqual([]);
  });

  it('breaks inflow ties by lower inId', () => {
    const res = suggestPairs(
      [tx('o1', 'a', '2026-11-12', -100n)],
      [tx('i2', 'b', '2026-11-13', 100n), tx('i1', 'c', '2026-11-11', 100n)],
    );
    expect(res).toHaveLength(1);
    expect(res[0]!.inId).toBe('i1');
  });
});
