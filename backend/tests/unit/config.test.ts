import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/app_init/config.js';

const JWT = 'j'.repeat(40);
const CSRF = 'c'.repeat(40);

function validEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '3000',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/proteccion_animal_test',
    DB_POOL_MAX: '2',
    DB_CONNECTION_TIMEOUT_MS: '1000',
    DB_IDLE_TIMEOUT_MS: '2000',
    DB_STATEMENT_TIMEOUT_MS: '3000',
    JWT_SECRET: JWT,
    CSRF_SECRET: CSRF,
    AUTH_ISSUER: 'proteccion-animal',
    AUTH_AUDIENCE: 'proteccion-animal-web',
  };
}

describe('loadConfig', () => {
  it('acepta un entorno válido y expone la configuración tipada', () => {
    const config = loadConfig(validEnv());
    expect(config.nodeEnv).toBe('test');
    expect(config.port).toBe(3000);
    expect(config.db.max).toBe(2);
    expect(config.db.statementTimeoutMillis).toBe(3000);
    expect(config.auth.jwtSecret).toBe(JWT);
    expect(config.auth.csrfSecret).not.toBe(config.auth.jwtSecret);
    expect(config.testDatabaseUrl).toBeUndefined();
    expect(config.auth.appOrigin).toBe('http://127.0.0.1:3000');
    expect(config.auth.captcha.scoreThreshold).toBe(0.5);
    expect(config.auth.captcha.allowedHostname).toBe('127.0.0.1');
    expect(config.auth.rateLimit.loginAccountMaxFailures).toBe(5);
    expect(config.auth.rateLimit.loginIpMax).toBe(30);
    expect(config.auth.rateLimit.registerIpMax).toBe(5);
    expect(config.auth.rateLimit.adoptionRequestAccountMax).toBe(10);
    expect(config.auth.rateLimit.adoptionRequestWindowMs).toBe(3600000);
  });

  it('configura por separado el límite de solicitudes frente al límite de autenticación', () => {
    const config = loadConfig({
      ...validEnv(),
      AUTH_RATE_WINDOW_MS: '60000',
      ADOPTION_REQUEST_ACCOUNT_MAX: '20',
      ADOPTION_REQUEST_RATE_WINDOW_MS: '7200000',
    });

    expect(config.auth.rateLimit.windowMs).toBe(60000);
    expect(config.auth.rateLimit.adoptionRequestAccountMax).toBe(20);
    expect(config.auth.rateLimit.adoptionRequestWindowMs).toBe(7200000);
  });

  it('exige APP_ORIGIN https y claves CAPTCHA en producción sin volcar valores', () => {
    expect(() => loadConfig({ ...validEnv(), NODE_ENV: 'production' })).toThrow(/APP_ORIGIN/);
    const production = {
      ...validEnv(),
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://proteccion.test',
      GOOGLE_PROJECT_ID: 'proyecto-demo',
      GOOGLE_API_KEY: 'clave-demo',
      GOOGLE_RECAPTCHA_SITE_KEY: 'sitio-demo',
      CAPTCHA_SCORE_THRESHOLD: '0.7',
    };
    const config = loadConfig(production);
    expect(config.auth.appOrigin).toBe('https://proteccion.test');
    expect(config.auth.captcha.scoreThreshold).toBe(0.7);
    expect(config.auth.captcha.allowedHostname).toBe('proteccion.test');
    expect(() => loadConfig({ ...production, APP_ORIGIN: 'http://proteccion.test' })).toThrow(
      /APP_ORIGIN/,
    );
  });

  it('rechaza umbral de puntuación y hostname CAPTCHA inválidos sin exponer secretos', () => {
    for (const [key, value] of [
      ['CAPTCHA_SCORE_THRESHOLD', '1.5'],
      ['CAPTCHA_ALLOWED_HOSTNAME', 'https://proteccion.test/'],
      ['APP_ORIGIN', 'https://proteccion.test/ruta'],
    ] as const) {
      try {
        loadConfig({ ...validEnv(), [key]: value });
        expect.unreachable();
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        expect(message).toContain(key);
        expect(message).not.toContain(JWT);
        expect(message).not.toContain(CSRF);
      }
    }
  });

  it('rechaza secretos ausentes o cortos sin volcar valores', () => {
    const env = { ...validEnv(), JWT_SECRET: 'corto' };
    try {
      loadConfig(env);
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).toContain('JWT_SECRET');
      expect(message).not.toContain('corto');
      expect(message).not.toContain(CSRF);
    }
  });

  it('rechaza secretos idénticos', () => {
    const env = { ...validEnv(), CSRF_SECRET: JWT };
    expect(() => loadConfig(env)).toThrow(/CSRF_SECRET/);
  });

  it('rechaza DATABASE_URL ausente, marcadores o esquema no postgres', () => {
    for (const value of [
      undefined,
      'postgresql://<u>:<p>@127.0.0.1:5432/proteccion_animal_test',
      'mysql://a:b@host/db',
    ]) {
      expect(() => loadConfig({ ...validEnv(), DATABASE_URL: value })).toThrow(/DATABASE_URL/);
    }
  });

  it('rechaza Puerto y límites no numéricos o fuera de rango', () => {
    for (const [key, value] of [
      ['PORT', 'abc'],
      ['PORT', '70000'],
      ['DB_POOL_MAX', '0'],
      ['DB_POOL_MAX', '101'],
    ] as const) {
      expect(() => loadConfig({ ...validEnv(), [key]: value })).toThrow(new RegExp(key));
    }
  });

  it('no incluye secretos en el mensaje de error aunque otra variable falle', () => {
    const env = { ...validEnv(), PORT: 'invalid' };
    try {
      loadConfig(env);
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).toContain('PORT');
      expect(message).not.toContain(JWT);
      expect(message).not.toContain(CSRF);
    }
  });
});
