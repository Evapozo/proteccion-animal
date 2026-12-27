import { describe, expect, it } from 'vitest';
import {
  assertUniqueJsonKeys,
  DuplicateJsonKeyError,
  InvalidJsonBodyError,
} from '../../src/modules/_shared_/models/validation.js';

describe('assertUniqueJsonKeys', () => {
  it('acepta JSON válido sin claves duplicadas', () => {
    expect(() => assertUniqueJsonKeys('{"email":"a@test.com","active":true}')).not.toThrow();
  });

  it('rechaza claves duplicadas en el objeto principal', () => {
    expect(() => assertUniqueJsonKeys('{"role":"USER","role":"ADMIN"}')).toThrow(
      DuplicateJsonKeyError,
    );
  });

  it('rechaza claves duplicadas en objetos anidados', () => {
    expect(() => assertUniqueJsonKeys('{"user":{"role":"USER","role":"ADMIN"}}')).toThrow(
      DuplicateJsonKeyError,
    );
  });

  it('permite claves iguales en objetos diferentes', () => {
    expect(() => assertUniqueJsonKeys('[{"id":1},{"id":2}]')).not.toThrow();
  });

  it('detecta claves duplicadas con escapes Unicode', () => {
    expect(() => assertUniqueJsonKeys('{"role":"USER","\\u0072ole":"ADMIN"}')).toThrow(
      DuplicateJsonKeyError,
    );
  });

  it('rechaza JSON malformado', () => {
    expect(() => assertUniqueJsonKeys('{"email":')).toThrow(InvalidJsonBodyError);
  });
});
