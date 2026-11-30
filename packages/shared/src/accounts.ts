import { z } from 'zod';

export const ACCOUNT_TYPES = [
  'checking',
  'savings',
  'credit_card',
  'investment',
  'loan',
  'cash',
  'other',
] as const;

export const CreateAccountSchema = z.object({
  name: z.string().min(1),
  institutionName: z.string().min(1),
  type: z.enum(ACCOUNT_TYPES),
  last4: z.string().regex(/^\d{4}$/).optional(),
  importProfileKey: z.string(),
  isBudgetAccount: z.boolean(),
});

export const UpdateAccountSchema = z.object({
  name: z.string().min(1).optional(),
  archived: z.boolean().optional(),
  importProfileKey: z.string().optional(),
  isBudgetAccount: z.boolean().optional(),
});

export type CreateAccountInput = z.infer<typeof CreateAccountSchema>;
export type UpdateAccountInput = z.infer<typeof UpdateAccountSchema>;
