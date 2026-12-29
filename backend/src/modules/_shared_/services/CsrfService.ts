import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../../../app_init/config.js';

const PRE_SESSION_TTL_SECONDS = 10 * 60;

export interface CsrfBinding {
  readonly value: string;
  readonly maxAgeMs: number;
  readonly preSessionToken?: string;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export class CsrfService {
  private readonly secret: string;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(authConfig: AppConfig['auth']) {
    this.secret = authConfig.csrfSecret;
    this.issuer = authConfig.issuer;
    this.audience = authConfig.audience;
  }

  createPreSession(): { token: string; nonce: string; maxAgeMs: number } {
    const nonce = randomBytes(24).toString('base64url');
    const token = jwt.sign({}, this.secret, {
      algorithm: 'HS256',
      issuer: this.issuer,
      audience: this.audience,
      subject: nonce,
      jwtid: nonce,
      expiresIn: PRE_SESSION_TTL_SECONDS,
    });
    return { token, nonce, maxAgeMs: PRE_SESSION_TTL_SECONDS * 1000 };
  }

  verifyPreSession(token: string | undefined): { nonce: string; exp: number } | undefined {
    if (!token) return undefined;
    try {
      const payload = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
      });
      if (typeof payload === 'string') return undefined;
      if (
        typeof payload.sub !== 'string' ||
        typeof payload.jti !== 'string' ||
        payload.sub !== payload.jti ||
        typeof payload.exp !== 'number'
      ) {
        return undefined;
      }
      return { nonce: payload.sub, exp: payload.exp };
    } catch {
      return undefined;
    }
  }

  signXsrf(binding: string): string {
    const signature = createHmac('sha256', this.secret).update(binding).digest('base64url');
    return `${binding}.${signature}`;
  }

  /** Comprueba igualdad del par cookie/header, firma HMAC y vínculo con la sesión esperada. */
  verifyXsrf(cookieValue: unknown, headerValue: unknown, expectedBinding: string): boolean {
    if (typeof cookieValue !== 'string' || typeof headerValue !== 'string') return false;
    if (cookieValue.length === 0 || !safeEqual(cookieValue, headerValue)) return false;

    const separator = cookieValue.indexOf('.');
    if (separator <= 0) return false;

    const binding = cookieValue.slice(0, separator);
    const signature = cookieValue.slice(separator + 1);
    if (!safeEqual(binding, expectedBinding)) return false;

    const expected = createHmac('sha256', this.secret).update(binding).digest('base64url');
    return safeEqual(signature, expected);
  }

  resolveBindingForRequest(
    jwtJti: string | undefined,
    preSessionToken: string | undefined,
    sessionMaxAgeMs: number,
  ): CsrfBinding | undefined {
    if (jwtJti !== undefined) {
      return { value: jwtJti, maxAgeMs: sessionMaxAgeMs };
    }
    const preSession = this.verifyPreSession(preSessionToken);
    if (preSession === undefined) return undefined;
    return {
      value: preSession.nonce,
      maxAgeMs: Math.max(0, preSession.exp * 1000 - Date.now()),
      ...(preSessionToken === undefined ? {} : { preSessionToken }),
    };
  }
}
