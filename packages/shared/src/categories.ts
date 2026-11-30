import { z } from 'zod';

export const CATEGORY_KINDS = ['income', 'expense'] as const;

export const CreateGroupSchema = z.object({
  name: z.string().trim().min(1),
});

export const UpdateGroupSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    sortOrder: z.number().int().optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export const CreateCategorySchema = z.object({
  groupId: z.string().uuid(),
  name: z.string().trim().min(1),
  kind: z.enum(CATEGORY_KINDS),
});

// strict(): kind cannot change after creation (would silently alter netting).
export const UpdateCategorySchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    sortOrder: z.number().int().optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export type CategoryKind = (typeof CATEGORY_KINDS)[number];
export type CreateGroupInput = z.infer<typeof CreateGroupSchema>;
export type UpdateGroupInput = z.infer<typeof UpdateGroupSchema>;
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;
