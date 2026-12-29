import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError } from '../../../_shared_/models/errors.js';

export const BCRYPT_COST = 12;
export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_BYTES = 72;

let dummyHashPromise: Promise<string> | undefined;

function assertNewPassword(plain: string): void {
  if (plain.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(plain, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Datos inválidos');
  }
}

export class PasswordHasherService {
  async hash(plain: string): Promise<string> {
    assertNewPassword(plain);
    return bcrypt.hash(plain, BCRYPT_COST);
  }

  async verify(plain: string, hash: string): Promise<boolean> {
    try {
      return await bcrypt.compare(plain, hash);
    } catch {
      return false;
    }
  }

  /** Iguala el coste de verificación cuando la cuenta no existe o está inactiva. */
  async verifyDummy(plain: string): Promise<void> {
    dummyHashPromise ??= bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_COST);
    await bcrypt.compare(plain, await dummyHashPromise);
  }
}
