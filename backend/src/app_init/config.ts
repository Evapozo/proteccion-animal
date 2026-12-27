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
  })
  .strict()
  .refine((env) => env.JWT_SECRET !== env.CSRF_SECRET, {
    path: ['CSRF_SECRET'],
    message: 'Debe ser independiente de JWT_SECRET',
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
    },
  };
}
