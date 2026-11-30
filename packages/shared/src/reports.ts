import { z } from 'zod';

export const monthQuerySchema = z.object({
  month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM with year >= 1000'),
});

export const yearQuerySchema = z.object({
  year: z.string().regex(/^[1-9]\d{3}$/, 'year must be 4 digits, >= 1000'),
});

export type SubcategorySummary = {
  categoryId: string;
  group: string;
  name: string;
  kind: 'income' | 'expense';
  netCents: bigint;
};

export type MonthlySummary = {
  month: string;
  incomeCents: bigint;
  spendingCents: bigint;
  netCents: bigint;
  bySubcategory: SubcategorySummary[];
};
