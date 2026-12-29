import { z } from 'zod';
import {
  entityIdSchema,
  paginationQuerySchema,
  trimmedTextSchema,
} from '../../../_shared_/models/validation.js';

const nullableDescriptionSchema = z.union([z.null(), trimmedTextSchema(4000)]);

const httpsUrlSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(500)
      .refine((value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === 'https:' && parsed.hostname.length > 0;
        } catch {
          return false;
        }
      }, 'URL https válida requerida'),
  );

const nullableImageUrlSchema = z.union([z.null(), httpsUrlSchema]);

export const animalIdSchema = entityIdSchema;

export const animalStatusSchema = z.enum(['AVAILABLE', 'ADOPTED']);

export const includeArchivedSchema = z.enum(['true', 'false']).optional();

export const listAnimalsQuerySchema = z.strictObject({
  species: trimmedTextSchema(50).optional(),
  status: animalStatusSchema.optional(),
  includeArchived: includeArchivedSchema,
  ...paginationQuerySchema,
});

export const animalDetailQuerySchema = z.strictObject({
  includeArchived: includeArchivedSchema,
});

export const emptyBodySchema = z.strictObject({});

const animalFieldsSchema = {
  name: trimmedTextSchema(100),
  species: trimmedTextSchema(50),
  breed: trimmedTextSchema(100),
  age: z.number().int().min(0).max(2147483647),
  sex: trimmedTextSchema(10),
  description: nullableDescriptionSchema.optional(),
  image_url: nullableImageUrlSchema.optional(),
};

export const createAnimalSchema = z.strictObject(animalFieldsSchema);

export const patchAnimalSchema = z
  .strictObject(animalFieldsSchema)
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Se requiere al menos un campo');

export type ListAnimalsQuery = z.infer<typeof listAnimalsQuerySchema>;
export type AnimalDetailQuery = z.infer<typeof animalDetailQuerySchema>;
export type CreateAnimalInput = z.infer<typeof createAnimalSchema>;
export type PatchAnimalInput = z.infer<typeof patchAnimalSchema>;
