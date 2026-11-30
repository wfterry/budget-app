import { z } from 'zod';

export const MAX_TRANSACTION_LIMIT = 500;
export const DEFAULT_TRANSACTION_LIMIT = 200;

export const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM');

export const ListTransactionsQuerySchema = z
  .object({
    accountId: z.string().uuid().optional(),
    month: MonthSchema.optional(),
    categoryId: z.string().uuid().optional(),
    q: z.string().trim().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_TRANSACTION_LIMIT).default(DEFAULT_TRANSACTION_LIMIT),
    /** Rows to skip, for paging. The response's X-Total-Count header gives the filtered total. */
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

// strict(): amount, dates and raw text are immutable.
export const UpdateTransactionSchema = z
  .object({
    categoryId: z.string().uuid().nullable().optional(),
    payeeDisplay: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    cleared: z.boolean().optional(),
    isTransfer: z.boolean().optional(),
  })
  .strict();

export type ListTransactionsQuery = z.infer<typeof ListTransactionsQuerySchema>;
export type UpdateTransactionInput = z.infer<typeof UpdateTransactionSchema>;

/** `amountCents` is a decimal string so bigint precision survives JSON. */
export interface TransactionDto {
  id: string;
  accountId: string;
  postedOn: string;
  transactionDate: string | null;
  amountCents: string;
  payee: string;
  payeeRaw: string;
  payeeDisplay: string | null;
  memoRaw: string | null;
  bankReference: string | null;
  categoryId: string | null;
  isTransfer: boolean;
  cleared: boolean;
  manuallyEdited: boolean;
  notes: string | null;
  suggestedCategory: string | null;
}

export const BulkCategorizeSchema = z
  .object({
    transactionIds: z.array(z.string().uuid()).min(1).max(MAX_TRANSACTION_LIMIT),
    categoryId: z.string().uuid().nullable(),
  })
  .strict();

export type BulkCategorizeInput = z.infer<typeof BulkCategorizeSchema>;
