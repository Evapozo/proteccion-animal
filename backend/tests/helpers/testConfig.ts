import type { AppConfig } from '../../src/app_init/config.js';

/** Configuración ficticia solo para pruebas; sin secretos ni credenciales reales. */
export function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 3000,
    db: {
      connectionString: 'postgresql://invalid:invalid@127.0.0.1:5432/proteccion_animal_test',
      max: 1,
      connectionTimeoutMillis: 1000,
      idleTimeoutMillis: 1000,
      statementTimeoutMillis: 1000,
    },
    auth: {
      jwtSecret: 'j'.repeat(40),
      csrfSecret: 'c'.repeat(40),
      issuer: 'proteccion-animal',
      audience: 'proteccion-animal-web',
      appOrigin: 'http://127.0.0.1:3000',
      captcha: {
        allowedHostname: '127.0.0.1',
        scoreThreshold: 0.5,
        timeoutMs: 1000,
      },
      rateLimit: {
        loginIpMax: 30,
        loginAccountMaxFailures: 5,
        registerIpMax: 5,
        windowMs: 900000,
        adoptionRequestAccountMax: 10,
        adoptionRequestWindowMs: 3600000,
      },
    },
    ...overrides,
  };
}
