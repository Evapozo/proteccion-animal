import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CsrfService } from '../../src/modules/_shared_/services/CsrfService.js';
import { RateLimiter } from '../../src/modules/_shared_/services/RateLimiter.js';
import { requireRole } from '../../src/modules/_shared_/middlewares/roleMiddleware.js';
import { AppError } from '../../src/modules/_shared_/models/errors.js';
import { RecaptchaEnterpriseService } from '../../src/modules/publicZone/auth/services/CaptchaService.js';
import {
  JWT_TTL_SECONDS,
  JwtTokenService,
} from '../../src/modules/publicZone/auth/services/JwtTokenService.js';
import {
  BCRYPT_COST,
  MIN_PASSWORD_LENGTH,
  PasswordHasherService,
} from '../../src/modules/publicZone/auth/services/PasswordHasherService.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PasswordHasherService', () => {
  const hasher = new PasswordHasherService();

  it('hashea con bcrypt coste 12 y verifica sin recortar composición', async () => {
    const password = 'frase-larga-y-única-2026!'.repeat(1).padEnd(MIN_PASSWORD_LENGTH, 'x');
    const hash = await hasher.hash(password);
    expect(hash).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
    expect(BCRYPT_COST).toBe(12);
    expect(await hasher.verify(password, hash)).toBe(true);
    expect(await hasher.verify(`${password} `, hash)).toBe(false);
    expect(await hasher.verify('otra', hash)).toBe(false);
    expect(await hasher.verify('x', 'hash-inválido')).toBe(false);
  });

  it('rechaza contraseñas cortas y mayores de 72 bytes UTF-8', async () => {
    await expect(hasher.hash('a'.repeat(MIN_PASSWORD_LENGTH - 1))).rejects.toBeInstanceOf(AppError);
    await expect(hasher.hash('é'.repeat(37))).rejects.toBeInstanceOf(AppError);
  });
});

describe('JwtTokenService', () => {
  const service = new JwtTokenService(config.auth);

  it('emite HS256 con sub/iss/aud/jti/exp de 30 minutos y sin rol', () => {
    const issued = service.issue(7);
    const payload = jwt.decode(issued.token, { complete: true });
    expect(payload?.header.alg).toBe('HS256');
    const claims = payload?.payload;
    if (typeof claims === 'string' || claims === undefined) throw new Error('Payload inválido');
    expect(claims.sub).toBe('7');
    expect(claims.jti).toBe(issued.jti);
    expect(claims.iss).toBe(config.auth.issuer);
    expect(claims.aud).toBe(config.auth.audience);
    expect(claims.iat).toBeDefined();
    expect(claims.exp).toBe((claims.iat ?? 0) + JWT_TTL_SECONDS);
    expect(claims).not.toHaveProperty('role');
    expect(service.verify(issued.token)).toEqual({
      userId: 7,
      jti: issued.jti,
      exp: claims.exp,
    });
  });

  it('rechaza tokens manipulados, caducados, otro emisor/audiencia o algoritmo distinto', () => {
    const now = Math.floor(Date.now() / 1000);
    const sign = (payload: object, options: jwt.SignOptions) =>
      jwt.sign(payload, config.auth.jwtSecret, options);
    const base = { issuer: config.auth.issuer, audience: config.auth.audience };
    const expired = sign({}, { ...base, subject: '1', jwtid: 'jti-1', expiresIn: -10 });
    const wrongIssuer = sign(
      {},
      { issuer: 'otro', audience: config.auth.audience, subject: '1', jwtid: 'jti-2' },
    );
    const wrongAudience = sign(
      {},
      { issuer: config.auth.issuer, audience: 'otra', subject: '1', jwtid: 'jti-3' },
    );
    const wrongAlg = jwt.sign({}, config.auth.jwtSecret, {
      algorithm: 'HS384',
      ...base,
      subject: '1',
      jwtid: 'jti-4',
      expiresIn: 1800,
    });
    const noExp = sign({}, { ...base, subject: '1', jwtid: 'jti-5', noTimestamp: false });

    expect(service.verify(expired)).toBeNull();
    expect(service.verify(wrongIssuer)).toBeNull();
    expect(service.verify(wrongAudience)).toBeNull();
    expect(service.verify(wrongAlg)).toBeNull();
    expect(service.verify(noExp)).toBeNull();
    expect(service.verify(`${service.issue(1).token}x`)).toBeNull();
    expect(service.verify(undefined)).toBeNull();
    expect(now).toBeGreaterThan(0);
  });
});

describe('CsrfService', () => {
  const service = new CsrfService(config.auth);

  it('verifica firma HMAC, igualdad cookie/header y vínculo a la sesión', () => {
    const pre = service.createPreSession();
    const token = service.signXsrf(pre.nonce);
    expect(service.verifyPreSession(pre.token)?.nonce).toBe(pre.nonce);
    expect(service.verifyXsrf(token, token, pre.nonce)).toBe(true);
    expect(service.verifyXsrf(token, `${token}x`, pre.nonce)).toBe(false);
    expect(service.verifyXsrf(token, token, 'otra-sesion')).toBe(false);
    expect(
      service.verifyXsrf(`${pre.nonce}.firma-invalida`, `${pre.nonce}.firma-invalida`, pre.nonce),
    ).toBe(false);
    expect(service.verifyXsrf(undefined, undefined, pre.nonce)).toBe(false);
  });

  it('rechaza pre-sesión caducada y resuelve jti JWT antes que pre-sesión', () => {
    const expired = jwt.sign({}, config.auth.csrfSecret, {
      algorithm: 'HS256',
      issuer: config.auth.issuer,
      audience: config.auth.audience,
      subject: 'nonce-expirado',
      jwtid: 'nonce-expirado',
      expiresIn: -10,
    });
    expect(service.verifyPreSession(expired)).toBeUndefined();
    expect(service.resolveBindingForRequest(undefined, expired, 1800000)).toBeUndefined();

    const pre = service.createPreSession();
    expect(service.resolveBindingForRequest('jti-valido', pre.token, 1800000)?.value).toBe(
      'jti-valido',
    );
    expect(service.resolveBindingForRequest(undefined, pre.token, 1800000)?.value).toBe(pre.nonce);
  });
});

describe('RateLimiter', () => {
  it('aplica ventana fija y devuelve Retry-After positivo', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
    const limiter = new RateLimiter(1000);
    expect(limiter.consume('ip', 2).allowed).toBe(true);
    expect(limiter.consume('ip', 2).allowed).toBe(true);
    const blocked = limiter.consume('ip', 2);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
    limiter.increment('cuenta');
    expect(limiter.check('cuenta', 1).allowed).toBe(false);
    limiter.reset('cuenta');
    expect(limiter.check('cuenta', 1).allowed).toBe(true);
    vi.advanceTimersByTime(1001);
    expect(limiter.consume('ip', 2).allowed).toBe(true);
  });
  it('limita los intentos concurrentes por cuenta', () => {
    const limiter = new RateLimiter(900000);

    const reservations = Array.from({ length: 5 }, () => limiter.reserve('cuenta', 5));

    expect(reservations.every((r) => r.allowed)).toBe(true);
    expect(limiter.reserve('cuenta', 5).allowed).toBe(false);

    for (const reservation of reservations) {
      if (reservation.allowed) {
        reservation.finish('failure');
      }
    }

    expect(limiter.reserve('cuenta', 5).allowed).toBe(false);
  });

  it('libera reservas canceladas y reinicia fallos tras un login correcto', () => {
    const limiter = new RateLimiter(900000);

    const first = limiter.reserve('cuenta', 2);

    if (!first.allowed) {
      throw new Error('Reserva rechazada inesperadamente');
    }

    first.finish('failure');

    const second = limiter.reserve('cuenta', 2);

    if (!second.allowed) {
      throw new Error('Reserva rechazada inesperadamente');
    }

    expect(limiter.reserve('cuenta', 2).allowed).toBe(false);

    second.finish('cancel');

    const third = limiter.reserve('cuenta', 2);

    if (!third.allowed) {
      throw new Error('Reserva rechazada inesperadamente');
    }

    third.finish('success');
    third.finish('cancel');

    expect(limiter.check('cuenta', 1).allowed).toBe(true);
  });

  it('limita las claves almacenadas y libera las caducadas', () => {
    vi.useFakeTimers();

    const limiter = new RateLimiter(1000);

    for (let i = 0; i < 5000; i++) {
      expect(limiter.consume(`clave-${i}`, 1).allowed).toBe(true);
    }

    expect(limiter.consume('clave-adicional', 1).allowed).toBe(false);
    expect(limiter.consume('clave-0', 1).allowed).toBe(false);

    vi.advanceTimersByTime(1001);

    expect(limiter.consume('clave-adicional', 1).allowed).toBe(true);
  });
});

describe('requireRole', () => {
  it('permite roles exactos y rechaza sin sesión o con rol incorrecto', () => {
    const middleware = requireRole('ADMIN');
    const nextMock = vi.fn();
    const next = nextMock as unknown as NextFunction;
    const res = {} as Response;

    middleware({} as Request, res, next);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));

    nextMock.mockClear();
    middleware({ auth: { jti: 'j', user: { role: 'USER' } } } as unknown as Request, res, next);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));

    nextMock.mockClear();
    middleware({ auth: { jti: 'j', user: { role: 'ADMIN' } } } as unknown as Request, res, next);
    expect(nextMock).toHaveBeenCalledWith();
  });
});

describe('RecaptchaEnterpriseService (CreateAssessment v1)', () => {
  const captchaConfig = {
    ...config.auth.captcha,
    projectId: 'proyecto-demo',
    apiKey: 'clave-demo',
    siteKey: 'sitio-demo',
  };
  const validAssessment = () => ({
    tokenProperties: {
      valid: true,
      hostname: '127.0.0.1',
      createTime: new Date().toISOString(),
    },
    riskAnalysis: { score: 0.9 },
  });

  function makeFetch(body: unknown, ok = true): typeof fetch {
    return vi.fn(async () => ({
      ok,
      json: async () => body,
    })) as unknown as typeof fetch;
  }

  const context = { token: 'token-transitorio', action: 'login' as const };

  it('acepta evaluación válida y envía evento con siteKey sin exponer secretos', async () => {
    const fetchImpl = makeFetch(validAssessment());
    const service = new RecaptchaEnterpriseService(captchaConfig, fetchImpl);
    await expect(service.verify(context)).resolves.toBeUndefined();
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain('/v1/projects/proyecto-demo/assessments?key=');
    const sent = JSON.parse(String(init.body)) as {
      event: { token: string; siteKey: string };
    };
    expect(sent.event).toMatchObject({
      token: context.token,
      siteKey: 'sitio-demo',
    });
    expect(sent.event).not.toHaveProperty('expectedAction');
    expect(sent).not.toHaveProperty('assessment');
  });

  it('rechaza token inválido, hostname ajeno, createTime antiguo y score bajo con 400', async () => {
    const cases = [
      {
        ...validAssessment(),
        tokenProperties: { ...validAssessment().tokenProperties, valid: false },
      },
      {
        ...validAssessment(),
        tokenProperties: { ...validAssessment().tokenProperties, hostname: 'otro.test' },
      },
      {
        ...validAssessment(),
        tokenProperties: {
          ...validAssessment().tokenProperties,
          createTime: new Date(Date.now() - 3 * 60 * 1000).toISOString(),
        },
      },
      { ...validAssessment(), riskAnalysis: { score: 0.3 } },
      { ...validAssessment(), riskAnalysis: {} },
    ];
    for (const body of cases) {
      await expect(
        new RecaptchaEnterpriseService(captchaConfig, makeFetch(body)).verify(context),
      ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    }
  });

  it('devuelve 503 ante fallo del proveedor o falta de configuración (sin bypass)', async () => {
    await expect(
      new RecaptchaEnterpriseService(captchaConfig, makeFetch({}, false)).verify(context),
    ).rejects.toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' });
    await expect(
      new RecaptchaEnterpriseService(config.auth.captcha, makeFetch(validAssessment())).verify(
        context,
      ),
    ).rejects.toMatchObject({ status: 503, code: 'DEPENDENCY_UNAVAILABLE' });
  });

  it('comprueba acción solo si se configura expectedAction (checkbox no la garantiza)', async () => {
    const withAction = { ...captchaConfig, expectedAction: 'auth_login' };
    const noAction = validAssessment();
    await expect(
      new RecaptchaEnterpriseService(withAction, makeFetch(noAction)).verify(context),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      new RecaptchaEnterpriseService(
        withAction,
        makeFetch({
          ...noAction,
          tokenProperties: { ...noAction.tokenProperties, action: 'auth_login' },
        }),
      ).verify(context),
    ).resolves.toBeUndefined();
  });
});
