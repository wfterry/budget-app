import { describe, it, expect } from 'vitest';
import { spendingTooltip } from './SpendingBar';

describe('spendingTooltip', () => {
  it('shows net spend as positive dollars', () => {
    expect(spendingTooltip('12345')).toBe('$123.45');
  });

  it('keeps the leading minus on a net-refund expense line', () => {
    expect(spendingTooltip('-2500')).toBe('-$25.00');
  });
});
