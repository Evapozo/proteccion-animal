import { z } from 'zod';
import {
  MAX_ID,
  paginationQuerySchema,
  trimmedTextSchema,
} from '../../../_shared_/models/validation.js';

const captchaTokenSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => value.trim().length > 0, 'Token CAPTCHA vacío');

const bodyIdSchema = z.number().int().min(1).max(MAX_ID);

export const adoptionRequestIdSchema = z
  .string()
  .regex(/^\d+$/, 'Entero decimal requerido')
  .transform((value) => Number(value))
  .pipe(z.number().int().min(1).max(MAX_ID));

export const adoptionRequestStatusSchema = z.enum([
  'PENDING',
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
  'CLOSED',
]);

export const createAdoptionRequestSchema = z.strictObject({
  animal_id: bodyIdSchema,
  captchaToken: captchaTokenSchema,
});

export const listAdoptionRequestsQuerySchema = z.strictObject({
  status: adoptionRequestStatusSchema.optional(),
  ...paginationQuerySchema,
});

export const patchAdoptionRequestStatusSchema = z.strictObject({
  status: z.enum(['IN_REVIEW', 'APPROVED', 'REJECTED']),
  admin_notes: z.union([z.null(), trimmedTextSchema(4000)]).optional(),
});

export const historyQuerySchema = z.strictObject(paginationQuerySchema);

export type CreateAdoptionRequestInput = z.infer<typeof createAdoptionRequestSchema>;
export type ListAdoptionRequestsQuery = z.infer<typeof listAdoptionRequestsQuerySchema>;
export type PatchAdoptionRequestStatusInput = z.infer<typeof patchAdoptionRequestStatusSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
