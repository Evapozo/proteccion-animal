import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../../../../app_init/config.js';

export const JWT_TTL_SECONDS = 30 * 60;

export interface SessionClaims {
  readonly userId: number;
  readonly jti: string;
  readonly exp: number;
}

export interface IssuedToken {
  readonly token: string;
  readonly jti: string;
  readonly expiresInSeconds: number;
}

export class JwtTokenService {
  private readonly secret: string;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(authConfig: AppConfig['auth']) {
    this.secret = authConfig.jwtSecret;
    this.issuer = authConfig.issuer;
    this.audience = authConfig.audience;
  }

  issue(userId: number): IssuedToken {
    const jti = randomUUID();
    const token = jwt.sign({}, this.secret, {
      algorithm: 'HS256',
      issuer: this.issuer,
      audience: this.audience,
      subject: String(userId),
      jwtid: jti,
      expiresIn: JWT_TTL_SECONDS,
    });
    return { token, jti, expiresInSeconds: JWT_TTL_SECONDS };
  }

  /** Sin rol en el token: únicamente identidad, jti y vigencia; el rol se relee de DB. */
  verify(token: string | undefined): SessionClaims | null {
    if (!token) return null;
    try {
      const payload = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
      });
      if (typeof payload === 'string') return null;
      if (
        typeof payload.sub !== 'string' ||
        !/^[1-9]\d*$/.test(payload.sub) ||
        typeof payload.jti !== 'string' ||
        payload.jti.length === 0 ||
        typeof payload.exp !== 'number'
      ) {
        return null;
      }
      const userId = Number(payload.sub);
      if (!Number.isSafeInteger(userId)) return null;
      return { userId, jti: payload.jti, exp: payload.exp };
    } catch {
      return null;
    }
  }
}
