import { z } from 'zod';

export const MATCH_TYPES = ['contains', 'starts', 'equals', 'regex'] as const;

const centsString = z
  .string()
  .regex(/^-?\d{1,19}$/, 'must be an integer string of cents (max 19 digits)');

const ruleFields = {
  accountId: z.string().uuid().nullable().optional(),
  matchText: z.string().min(1).max(200),
  matchType: z.enum(MATCH_TYPES),
  amountMinCents: centsString.nullable().optional(),
  amountMaxCents: centsString.nullable().optional(),
  renameTo: z.string().trim().min(1).max(200).nullable().optional(),
  setsCategoryId: z.string().uuid().nullable().optional(),
  setsTransfer: z.boolean().nullable().optional(),
  priority: z.number().int(),
  enabled: z.boolean().default(true),
};

const CENTS_RE = /^-?\d{1,19}$/;
// Malformed values are reported by the field-level regex; only compare well-formed pairs.
const minLeMax = (v: { amountMinCents?: string | null; amountMaxCents?: string | null }) =>
  v.amountMinCents == null ||
  v.amountMaxCents == null ||
  !CENTS_RE.test(v.amountMinCents) ||
  !CENTS_RE.test(v.amountMaxCents) ||
  BigInt(v.amountMinCents) <= BigInt(v.amountMaxCents);
const minLeMaxMsg = { message: 'amountMinCents must be <= amountMaxCents', path: ['amountMinCents'] };

export const RuleSchema = z.object(ruleFields).refine(minLeMax, minLeMaxMsg);

export const UpdateRuleSchema = z
  .object({
    accountId: ruleFields.accountId,
    matchText: ruleFields.matchText.optional(),
    matchType: ruleFields.matchType.optional(),
    amountMinCents: ruleFields.amountMinCents,
    amountMaxCents: ruleFields.amountMaxCents,
    renameTo: ruleFields.renameTo,
    setsCategoryId: ruleFields.setsCategoryId,
    setsTransfer: ruleFields.setsTransfer,
    priority: ruleFields.priority.optional(),
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine(minLeMax, minLeMaxMsg);

export type RuleInput = z.infer<typeof RuleSchema>;
export type UpdateRuleInput = z.infer<typeof UpdateRuleSchema>;

export interface RuleDto {
  id: string;
  accountId: string | null;
  matchText: string;
  matchType: (typeof MATCH_TYPES)[number];
  amountMinCents: string | null;
  amountMaxCents: string | null;
  renameTo: string | null;
  setsCategoryId: string | null;
  setsTransfer: boolean | null;
  priority: number;
  enabled: boolean;
}
