import { z } from 'zod';
import { entityIdSchema, paginationQuerySchema } from '../../../_shared_/models/validation.js';

export const userIdSchema = entityIdSchema;

export const listUsersQuerySchema = z.strictObject(paginationQuerySchema);

export const patchUserSchema = z
  .strictObject({
    role: z.enum(['USER', 'VOLUNTEER', 'ADMIN']).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => value.role !== undefined || value.active !== undefined, {
    message: 'Se requiere role o active',
  });

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type PatchUserInput = z.infer<typeof patchUserSchema>;
