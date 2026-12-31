import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

export interface DbConfig {
  readonly connectionString: string;
  readonly max: number;
  readonly connectionTimeoutMillis: number;
  readonly idleTimeoutMillis: number;
  readonly statementTimeoutMillis: number;
}

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly db: DbConfig;
  readonly testDatabaseUrl?: string;
  readonly auth: {
    readonly jwtSecret: string;
    readonly csrfSecret: string;
    readonly issuer: string;
    readonly audience: string;
    readonly appOrigin: string;
    readonly captcha: {
      readonly projectId?: string;
      readonly apiKey?: string;
      readonly siteKey?: string;
      readonly allowedHostname: string;
      readonly scoreThreshold: number;
      readonly expectedAction?: string;
      readonly timeoutMs: number;
    };
    readonly rateLimit: {
      readonly loginIpMax: number;
      readonly loginAccountMaxFailures: number;
      readonly registerIpMax: number;
      readonly windowMs: number;
      readonly adoptionRequestAccountMax: number;
      readonly adoptionRequestWindowMs: number;
    };
  };
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

const positiveInt = (defaultValue: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(max))
    .optional()
    .default(defaultValue);

const secret = z
  .string()
  .min(32)
  .refine((value) => !/[<>]/.test(value), 'Marcador sin sustituir');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: positiveInt(3000, 65535),
    DATABASE_URL: z
      .string()
      .trim()
      .url()
      .refine(
        (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
        'Protocolo inválido',
      )
      .refine((value) => !/[<>]/.test(value), 'Marcador sin sustituir')
      .refine((value) => {
        try {
          const url = new URL(value);

          return (
            url.hostname.length > 0 &&
            url.pathname.length > 1 &&
            url.username.length > 0 &&
            url.password.length > 0
          );
        } catch {
          return false;
        }
      }, 'URL de conexión inválida o credenciales ausentes'),
    DB_POOL_MAX: positiveInt(10, 100),
    DB_CONNECTION_TIMEOUT_MS: positiveInt(5000, 60000),
    DB_IDLE_TIMEOUT_MS: positiveInt(30000, 600000),
    DB_STATEMENT_TIMEOUT_MS: positiveInt(5000, 60000),
    TEST_DATABASE_URL: z
      .string()
      .trim()
      .url()
      .refine(
        (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
        'Protocolo inválido',
      )
      .refine((value) => !/[<>]/.test(value), 'Marcador sin sustituir')
      .optional(),
    JWT_SECRET: secret,
    CSRF_SECRET: secret,
    AUTH_ISSUER: z.string().trim().min(1).default('proteccion-animal'),
    AUTH_AUDIENCE: z.string().trim().min(1).default('proteccion-animal-web'),
    APP_ORIGIN: z
      .string()
      .trim()
      .url()
      .refine((value) => {
        try {
          const url = new URL(value);
          return (
            (url.protocol === 'http:' || url.protocol === 'https:') &&
            url.pathname === '/' &&
            url.search === '' &&
            url.hash === ''
          );
        } catch {
          return false;
        }
      }, 'Origen inválido')
      .optional(),
    CAPTCHA_ALLOWED_HOSTNAME: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .regex(/^[a-z0-9.-]+$/i, 'Hostname inválido')
      .optional(),
    CAPTCHA_SCORE_THRESHOLD: z
      .string()
      .regex(/^(0(\.\d+)?|1(\.0+)?)$/)
      .default('0.5')
      .transform(Number)
      .pipe(z.number().min(0).max(1)),
    CAPTCHA_EXPECTED_ACTION: z.string().trim().min(1).max(100).optional(),
    CAPTCHA_TIMEOUT_MS: positiveInt(5000, 15000),
    GOOGLE_PROJECT_ID: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .refine((v) => !/[<>]/.test(v))
      .optional(),
    GOOGLE_API_KEY: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((v) => !/[<>]/.test(v))
      .optional(),
    GOOGLE_RECAPTCHA_SITE_KEY: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((v) => !/[<>]/.test(v))
      .optional(),
    LOGIN_IP_MAX: positiveInt(30, 1000),
    LOGIN_ACCOUNT_MAX_FAILURES: positiveInt(5, 100),
    REGISTER_IP_MAX: positiveInt(5, 100),
    AUTH_RATE_WINDOW_MS: positiveInt(900000, 3600000),
    ADOPTION_REQUEST_ACCOUNT_MAX: positiveInt(10, 1000),
    ADOPTION_REQUEST_RATE_WINDOW_MS: positiveInt(3600000, 86400000),
  })
  .strict()
  .refine((env) => env.JWT_SECRET !== env.CSRF_SECRET, {
    path: ['CSRF_SECRET'],
    message: 'Debe ser independiente de JWT_SECRET',
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const missing: string[] = [];
    if (env.APP_ORIGIN === undefined || !env.APP_ORIGIN.startsWith('https://')) {
      missing.push('APP_ORIGIN(https)');
    }
    for (const key of [
      'GOOGLE_PROJECT_ID',
      'GOOGLE_API_KEY',
      'GOOGLE_RECAPTCHA_SITE_KEY',
    ] as const) {
      if (env[key] === undefined) missing.push(key);
    }
    if (missing.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: `Requerido en producción: ${missing.join(', ')}`,
      });
    }
  });

const ALLOWED_ENV_KEYS = [
  'NODE_ENV',
  'HOST',
  'PORT',
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'DB_POOL_MAX',
  'DB_CONNECTION_TIMEOUT_MS',
  'DB_IDLE_TIMEOUT_MS',
  'DB_STATEMENT_TIMEOUT_MS',
  'JWT_SECRET',
  'CSRF_SECRET',
  'AUTH_ISSUER',
  'AUTH_AUDIENCE',
  'APP_ORIGIN',
  'CAPTCHA_ALLOWED_HOSTNAME',
  'CAPTCHA_SCORE_THRESHOLD',
  'CAPTCHA_EXPECTED_ACTION',
  'CAPTCHA_TIMEOUT_MS',
  'GOOGLE_PROJECT_ID',
  'GOOGLE_API_KEY',
  'GOOGLE_RECAPTCHA_SITE_KEY',
  'LOGIN_IP_MAX',
  'LOGIN_ACCOUNT_MAX_FAILURES',
  'REGISTER_IP_MAX',
  'AUTH_RATE_WINDOW_MS',
  'ADOPTION_REQUEST_ACCOUNT_MAX',
  'ADOPTION_REQUEST_RATE_WINDOW_MS',
] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env === process.env) {
    const loaded = dotenv.config({
      path: path.resolve(moduleDir, '../../.env'),
      override: false,
      quiet: true,
    });
    const unknown = Object.keys(loaded.parsed ?? {}).filter(
      (key) => !(ALLOWED_ENV_KEYS as readonly string[]).includes(key),
    );
    if (unknown.length > 0) {
      throw new Error(
        `Configuración de entorno inválida: claves no reconocidas en .env: ${unknown.join(', ')}`,
      );
    }
  }

  const source: Record<string, string | undefined> = {};
  for (const key of ALLOWED_ENV_KEYS) {
    const value = env[key];
    if (value !== undefined) source[key] = value;
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'raíz'}(${issue.code})`)
      .join(', ');
    // Nunca incluir valores recibidos: pueden contener credenciales o secretos.
    throw new Error(`Configuración de entorno inválida: ${fields}`);
  }

  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    db: {
      connectionString: e.DATABASE_URL,
      max: e.DB_POOL_MAX,
      connectionTimeoutMillis: e.DB_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: e.DB_IDLE_TIMEOUT_MS,
      statementTimeoutMillis: e.DB_STATEMENT_TIMEOUT_MS,
    },
    ...(e.TEST_DATABASE_URL === undefined ? {} : { testDatabaseUrl: e.TEST_DATABASE_URL }),
    auth: {
      jwtSecret: e.JWT_SECRET,
      csrfSecret: e.CSRF_SECRET,
      issuer: e.AUTH_ISSUER,
      audience: e.AUTH_AUDIENCE,
      appOrigin: e.APP_ORIGIN ?? 'http://127.0.0.1:3000',
      captcha: {
        ...(e.GOOGLE_PROJECT_ID === undefined ? {} : { projectId: e.GOOGLE_PROJECT_ID }),
        ...(e.GOOGLE_API_KEY === undefined ? {} : { apiKey: e.GOOGLE_API_KEY }),
        ...(e.GOOGLE_RECAPTCHA_SITE_KEY === undefined
          ? {}
          : { siteKey: e.GOOGLE_RECAPTCHA_SITE_KEY }),
        allowedHostname:
          e.CAPTCHA_ALLOWED_HOSTNAME ?? new URL(e.APP_ORIGIN ?? 'http://127.0.0.1:3000').hostname,
        scoreThreshold: e.CAPTCHA_SCORE_THRESHOLD,
        ...(e.CAPTCHA_EXPECTED_ACTION === undefined
          ? {}
          : { expectedAction: e.CAPTCHA_EXPECTED_ACTION }),
        timeoutMs: e.CAPTCHA_TIMEOUT_MS,
      },
      rateLimit: {
        loginIpMax: e.LOGIN_IP_MAX,
        loginAccountMaxFailures: e.LOGIN_ACCOUNT_MAX_FAILURES,
        registerIpMax: e.REGISTER_IP_MAX,
        windowMs: e.AUTH_RATE_WINDOW_MS,
        adoptionRequestAccountMax: e.ADOPTION_REQUEST_ACCOUNT_MAX,
        adoptionRequestWindowMs: e.ADOPTION_REQUEST_RATE_WINDOW_MS,
      },
    },
  };
}
