import { z } from 'zod';

export const budgetMonthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM');

export const budgetMonthQuerySchema = z.object({ month: budgetMonthSchema });

/** Decimal string of digits only (no sign), at most 19 digits. */
export const SetBudgetSchema = z.object({
  budgetedCents: z.string().regex(/^\d{1,19}$/, 'budgetedCents must be 1-19 digits'),
});

export const SuggestBudgetsSchema = z.object({
  lookbackMonths: z.number().int().min(1).max(12),
  endMonth: budgetMonthSchema,
});

export type BudgetDto = { categoryId: string; budgetedCents: string };
export type BudgetSuggestionDto = { categoryId: string; suggestedCents: string };
