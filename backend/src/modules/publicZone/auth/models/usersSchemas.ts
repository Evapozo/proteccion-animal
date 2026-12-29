import { z } from 'zod';

/** Texto decimal entero estricto: sin signos, espacios, decimales ni notación científica. */
const decimalInteger = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, 'Entero decimal requerido')
    .transform((value) => Number(value))
    .pipe(z.number().int().min(min).max(max));

export const userIdSchema = decimalInteger(1, 2147483647);

export const listUsersQuerySchema = z.strictObject({
  limit: decimalInteger(1, 100).optional(),
  offset: decimalInteger(0, 10000).optional(),
});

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
