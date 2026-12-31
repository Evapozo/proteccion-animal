import { z, type ZodType } from 'zod';
import { AppError } from './errors.js';

export const DEFAULT_LIMIT = 20;
export const DEFAULT_OFFSET = 0;
export const MAX_ID = 2147483647;

/** Texto decimal entero estricto: sin signos, espacios, decimales ni notación científica. */
export function decimalIntegerSchema(min: number, max: number) {
  return z
    .string()
    .regex(/^\d+$/, 'Entero decimal requerido')
    .transform((value) => Number(value))
    .pipe(z.number().int().min(min).max(max));
}

export const entityIdSchema = decimalIntegerSchema(1, MAX_ID);

export const paginationQuerySchema = {
  limit: decimalIntegerSchema(1, 100).optional(),
  offset: decimalIntegerSchema(0, 10000).optional(),
} as const;

/** Texto recortado con longitud 1..max; vacío o solo espacios inválidos. */
export function trimmedTextSchema(max: number) {
  return z
    .string()
    .refine((value) => !value.includes('\u0000'), 'Carácter no permitido')
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(max));
}

export class InvalidJsonBodyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidJsonBodyError';
  }
}

export class DuplicateJsonKeyError extends InvalidJsonBodyError {
  constructor() {
    super('Clave JSON duplicada');
    this.name = 'DuplicateJsonKeyError';
  }
}

/** Valida el JSON y detecta claves repetidas en cada objeto. */
export function assertUniqueJsonKeys(text: string): void {
  try {
    JSON.parse(text);
  } catch {
    throw new InvalidJsonBodyError('JSON malformado');
  }

  const stack: (Set<string> | null)[] = [];

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '{') {
      stack.push(new Set<string>());
    } else if (char === '[') {
      stack.push(null);
    } else if (char === '}' || char === ']') {
      stack.pop();
    } else if (char === '"') {
      const start = i;

      i++;

      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }

        if (text[i] === '"') {
          break;
        }

        i++;
      }

      let next = i + 1;

      while (next < text.length && /\s/.test(text[next] ?? '')) {
        next++;
      }

      const keys = stack[stack.length - 1];

      if (text[next] === ':' && keys instanceof Set) {
        const key = JSON.parse(text.slice(start, i + 1)) as string;

        if (keys.has(key)) {
          throw new DuplicateJsonKeyError();
        }

        keys.add(key);
      }
    }
  }
}

export function parseStrict<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);

  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Datos inválidos');
  }

  return result.data;
}
