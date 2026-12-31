import { z } from 'zod';
import { trimmedTextSchema } from '../../../_shared_/models/validation.js';

const emailSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.string().min(1).max(255).pipe(z.email()));

const captchaTokenSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => value.trim().length > 0, 'Token CAPTCHA vacío');

const newPasswordSchema = z
  .string()
  .min(15)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Contraseña demasiado larga');

const loginPasswordSchema = z
  .string()
  .min(1)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Contraseña demasiado larga');

export const registerSchema = z.strictObject({
  name: trimmedTextSchema(150),
  email: emailSchema,
  password: newPasswordSchema,
  captchaToken: captchaTokenSchema,
});

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: loginPasswordSchema,
  captchaToken: captchaTokenSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
