import { describe, it, expect } from 'vitest';
import { dollarsToDigitCents } from './money';

describe('dollarsToDigitCents', () => {
  it('converts with string math', () => {
    expect(dollarsToDigitCents('200')).toBe('20000');
    expect(dollarsToDigitCents('12.5')).toBe('1250');
    expect(dollarsToDigitCents('0.05')).toBe('5');
    expect(dollarsToDigitCents('90071992547409.93')).toBe('9007199254740993');
  });
  it('rejects non-digit and negative input', () => {
    for (const bad of ['abc', '-5', '1.234', '', '1e3', '$5']) expect(dollarsToDigitCents(bad)).toBeUndefined();
  });
});
