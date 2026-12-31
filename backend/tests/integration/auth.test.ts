import { readFileSync } from 'node:fs';
import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request, { type Agent, type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app_init/config_pipeline_express/configPipeline.js';
import { CsrfService } from '../../src/modules/_shared_/services/CsrfService.js';
import { AppError } from '../../src/modules/_shared_/models/errors.js';
import {
  PRE_SESSION_COOKIE,
  SESSION_COOKIE,
  XSRF_COOKIE,
  XSRF_HEADER,
} from '../../src/modules/_shared_/http/sessionCookies.js';
import type {
  CaptchaCheckContext,
  CaptchaService,
} from '../../src/modules/publicZone/auth/services/CaptchaService.js';
import { PasswordHasherService } from '../../src/modules/publicZone/auth/services/PasswordHasherService.js';
import { createTestDb, type TestDbContext } from '../helpers/testDb.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig();
const ORIGIN = config.auth.appOrigin;
const NEW_PASSWORD = 'frase-nueva-de-prueba-2026!';

type CaptchaMode = 'ok' | 'invalid' | 'down';

const captchaStub: CaptchaService & {
  mode: CaptchaMode;
  lastAction?: CaptchaCheckContext['action'];
} = {
  mode: 'ok',
  async verify(context: CaptchaCheckContext) {
    this.lastAction = context.action;
    if (this.mode === 'down') {
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }
    if (this.mode === 'invalid') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Verificación CAPTCHA inválida');
    }
  },
};

let ctx: TestDbContext;
let app: Express;

function setCookies(res: Response): string[] {
  const raw: unknown = res.headers['set-cookie'];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') return [raw];
  return [];
}

function cookieValue(res: Response, name: string): string | undefined {
  for (const cookie of setCookies(res)) {
    if (cookie.startsWith(`${name}=`)) {
      return cookie.slice(name.length + 1).split(';')[0];
    }
  }
  return undefined;
}

function cookieLine(res: Response, name: string): string | undefined {
  return setCookies(res).find((cookie) => cookie.startsWith(`${name}=`));
}

async function getCsrf(agent: Agent | ReturnType<typeof request>): Promise<string> {
  const res = await agent.get('/api/auth/csrf').set('Origin', ORIGIN);
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ data: { status: 'ok' } });
  const value = cookieValue(res, XSRF_COOKIE);
  if (!value) throw new Error('Falta cookie XSRF-TOKEN');
  return value;
}

function seedPasswords(): Map<string, string> {
  const sql = readFileSync('src/db/seed.sql', 'utf8');
  const pattern =
    /'[^']+',\s*'([^']+@proteccion\.test)',\s*crypt\('([^']+)',\s*gen_salt\('bf',\s*12\)\)/g;
  const result = new Map<string, string>();
  for (const match of sql.matchAll(pattern)) {
    const email = match[1];
    const password = match[2];
    if (email && password) result.set(email, password);
  }
  return result;
}

const SEED_PASSWORD = seedPasswords().get('user@proteccion.test') ?? '';

async function seedUserByEmail(
  email: string,
): Promise<{ id: number; role: string; active: boolean }> {
  const res = await ctx.db.query<{ id: number; role: string; active: boolean }>(
    'SELECT id, role, active FROM users WHERE email = $1',
    [email],
  );
  const row = res.rows[0];
  if (!row) throw new Error('Fixture de seed ausente');
  return row;
}

beforeAll(async () => {
  ctx = await createTestDb();
  expect(SEED_PASSWORD.length).toBeGreaterThan(0);
});

beforeEach(() => {
  captchaStub.mode = 'ok';
  app = createApp(ctx.db, { config, captchaService: captchaStub });
});

afterEach(async () => {
  await ctx.db.query("DELETE FROM users WHERE email LIKE '%@auth-test.example'");
});

afterAll(async () => {
  await ctx.close();
});

describe('A01 registro', () => {
  it('registra USER activo con email normalizado, sin login automático ni hash', async () => {
    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const res = await agent
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, xsrf)
      .send({
        name: '  Usuario Nuevo  ',
        email: '  Mayus@Auth-Test.Example  ',
        password: NEW_PASSWORD,
        captchaToken: 'token-transitorio',
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Usuario Nuevo',
      email: 'mayus@auth-test.example',
      role: 'USER',
      active: true,
    });
    expect(res.body.data).not.toHaveProperty('password_hash');
    expect(cookieLine(res, SESSION_COOKIE)).toBeUndefined();
    expect(captchaStub.lastAction).toBe('register');

    const stored = await ctx.db.query<{ role: string; active: boolean; password_hash: string }>(
      'SELECT role, active, password_hash FROM users WHERE email = $1',
      ['mayus@auth-test.example'],
    );
    expect(stored.rows[0]?.role).toBe('USER');
    expect(stored.rows[0]?.active).toBe(true);
    expect(stored.rows[0]?.password_hash).toMatch(/^\$2[aby]\$12\$/);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);
  });

  it('rechaza duplicado 409, campos extra, password corta o >72 bytes, y errores CAPTCHA', async () => {
    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const post = (body: object) =>
      agent.post('/api/auth/register').set('Origin', ORIGIN).set(XSRF_HEADER, xsrf).send(body);

    const base = {
      name: 'Usuario Prueba',
      email: 'uno@auth-test.example',
      password: NEW_PASSWORD,
      captchaToken: 'token',
    };
    expect((await post(base)).status).toBe(201);
    expect((await post(base)).status).toBe(409);
    expect((await post({ ...base, email: 'dos@auth-test.example', role: 'ADMIN' })).status).toBe(
      400,
    );
    expect((await post({ ...base, email: 'dos@auth-test.example', active: false })).status).toBe(
      400,
    );
    expect(
      (await post({ ...base, email: 'dos@auth-test.example', password: 'corta-1234567' })).status,
    ).toBe(400);
    expect(
      (await post({ ...base, email: 'dos@auth-test.example', password: 'é'.repeat(37) })).status,
    ).toBe(400);
    expect(
      (await post({ ...base, email: 'dos@auth-test.example', name: 'Usuario\u0000Prueba' })).status,
    ).toBe(400);

    captchaStub.mode = 'invalid';
    const invalid = await post({ ...base, email: 'dos@auth-test.example' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    captchaStub.mode = 'down';
    const down = await post({ ...base, email: 'dos@auth-test.example' });
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
  });
});

describe('A02/A03 login, cookies y /me', () => {
  it('los hashes del seed son compatibles con bcryptjs y el login emite cookie 30 min', async () => {
    const hasher = new PasswordHasherService();
    for (const [email, password] of seedPasswords()) {
      const row = await ctx.db.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE email = $1',
        [email],
      );
      expect(row.rows[0]).toBeDefined();
      const hash = row.rows[0]?.password_hash;
      expect(hash).toBeDefined();
      if (hash === undefined) continue;
      expect(await hasher.verify(password, hash)).toBe(true);
    }

    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const res = await agent
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, xsrf)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ email: 'user@proteccion.test', role: 'USER' });
    expect(res.body.data).not.toHaveProperty('password_hash');
    expect(JSON.stringify(res.body)).not.toContain('eyJ');

    const sessionCookie = cookieLine(res, SESSION_COOKIE);
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    expect(sessionCookie).toMatch(/Path=\//);
    expect(sessionCookie).not.toMatch(/Domain=/);
    expect(sessionCookie).toMatch(/Max-Age=1800/i);
    expect(cookieLine(res, XSRF_COOKIE)).not.toMatch(/HttpOnly/i);
    expect(cookieLine(res, PRE_SESSION_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/i);

    const token = cookieValue(res, SESSION_COOKIE) ?? '';
    const payload = jwt.decode(token);
    if (typeof payload === 'string' || payload === null) throw new Error('JWT inválido');
    expect(payload.exp).toBe((payload.iat ?? 0) + 1800);
    expect(payload).not.toHaveProperty('role');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data).not.toHaveProperty('password_hash');
    expect(me.headers['cache-control']).toBe('no-store');
  });

  it('marca cookies Secure en producción', async () => {
    const prodConfig = makeTestConfig({
      nodeEnv: 'production',
      auth: {
        ...config.auth,
        appOrigin: 'https://proteccion.test',
        captcha: { ...config.auth.captcha, allowedHostname: 'proteccion.test' },
      },
    });
    const prodApp = createApp(ctx.db, { config: prodConfig, captchaService: captchaStub });
    const xsrfRes = await request(prodApp)
      .get('/api/auth/csrf')
      .set('Origin', prodConfig.auth.appOrigin);
    expect(xsrfRes.status).toBe(200);
    expect(cookieLine(xsrfRes, PRE_SESSION_COOKIE)).toMatch(/Secure/i);
    expect(cookieLine(xsrfRes, XSRF_COOKIE)).toMatch(/Secure/i);
    const xsrf = cookieValue(xsrfRes, XSRF_COOKIE) ?? '';
    const pre = cookieValue(xsrfRes, PRE_SESSION_COOKIE) ?? '';
    const login = await request(prodApp)
      .post('/api/auth/login')
      .set('Origin', prodConfig.auth.appOrigin)
      .set('Cookie', `${PRE_SESSION_COOKIE}=${pre}; ${XSRF_COOKIE}=${xsrf}`)
      .set(XSRF_HEADER, xsrf)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });
    expect(login.status).toBe(200);
    expect(cookieLine(login, SESSION_COOKIE)).toMatch(/Secure/i);
    expect(cookieLine(login, XSRF_COOKIE)).toMatch(/Secure/i);
  });

  it('respuestas genéricas ante credenciales erróneas, cuenta inexistente e inactiva', async () => {
    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const login = (email: string, password: string) =>
      agent
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, xsrf)
        .send({ email, password, captchaToken: 'token' });

    const wrong = await login('user@proteccion.test', 'contrasena-incorrecta-2026');
    const missing = await login('nadie@auth-test.example', 'contrasena-incorrecta-2026');
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
    expect(JSON.stringify(wrong.body)).not.toContain('user@proteccion.test');

    const seedUser = await seedUserByEmail('user@proteccion.test');
    try {
      await ctx.db.query('UPDATE users SET active = FALSE WHERE id = $1', [seedUser.id]);
      const inactive = await login('user@proteccion.test', SEED_PASSWORD);
      expect(inactive.status).toBe(401);
      expect(inactive.body).toEqual(wrong.body);
    } finally {
      await ctx.db.query('UPDATE users SET active = TRUE WHERE id = $1', [seedUser.id]);
    }

    const tooLong = await login('user@proteccion.test', 'é'.repeat(37));
    expect(tooLong.status).toBe(400);
    const empty = await login('user@proteccion.test', '');
    expect(empty.status).toBe(400);
  });

  it('limita intentos por cuenta y por IP con 429 y Retry-After', async () => {
    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const login = (email: string) =>
      agent
        .post('/api/auth/login')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, xsrf)
        .send({ email, password: 'contrasena-incorrecta-2026', captchaToken: 'token' });

    for (let i = 0; i < 5; i += 1) {
      expect((await login('bloqueada@auth-test.example')).status).toBe(401);
    }
    const accountBlocked = await login('bloqueada@auth-test.example');
    expect(accountBlocked.status).toBe(429);
    expect(accountBlocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(accountBlocked.headers['retry-after'])).toBeGreaterThan(0);

    // 5 fallos + 1 bloqueo de cuenta + 24 intentos = 30 consumidos por IP.
    for (let i = 0; i < 24; i += 1) {
      expect((await login(`ip-${i}@auth-test.example`)).status).toBe(401);
    }
    const ipBlocked = await login('otra@auth-test.example');
    expect(ipBlocked.status).toBe(429);
    expect(Number(ipBlocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('/me rechaza JWT inválido, caducado, otro iss/aud o algoritmo, y aplica cambios de DB', async () => {
    const me = (token: string) =>
      request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=${token}`);

    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const now = Math.floor(Date.now() / 1000);
    const base = {
      issuer: config.auth.issuer,
      audience: config.auth.audience,
      subject: '1',
      jwtid: 'jti-prueba',
    };
    const expired = jwt.sign({}, config.auth.jwtSecret, {
      ...base,
      expiresIn: -10,
    });
    const badSignature = jwt.sign({}, 's'.repeat(40), { ...base, expiresIn: 1800 });
    const badIssuer = jwt.sign({}, config.auth.jwtSecret, {
      ...base,
      issuer: 'otro',
      expiresIn: 1800,
    });
    const badAudience = jwt.sign({}, config.auth.jwtSecret, {
      ...base,
      audience: 'otra',
      expiresIn: 1800,
    });
    const badAlg = jwt.sign({}, config.auth.jwtSecret, {
      ...base,
      algorithm: 'HS384',
      expiresIn: 1800,
    });

    for (const token of [expired, badSignature, badIssuer, badAudience, badAlg, 'malformado']) {
      expect((await me(token)).status).toBe(401);
    }
    expect(now).toBeGreaterThan(0);

    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const login = await agent
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, xsrf)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });
    expect(login.status).toBe(200);

    const seedUser = await seedUserByEmail('user@proteccion.test');
    try {
      await ctx.db.query("UPDATE users SET role = 'VOLUNTEER' WHERE id = $1", [seedUser.id]);
      const changed = await agent.get('/api/auth/me');
      expect(changed.status).toBe(200);
      expect(changed.body.data.role).toBe('VOLUNTEER');

      await ctx.db.query('UPDATE users SET active = FALSE WHERE id = $1', [seedUser.id]);
      expect((await agent.get('/api/auth/me')).status).toBe(401);
    } finally {
      await ctx.db.query('UPDATE users SET role = $1, active = $2 WHERE id = $3', [
        seedUser.role,
        seedUser.active,
        seedUser.id,
      ]);
    }
  });
});

describe('A04/A05 logout y CSRF', () => {
  it('logout limpia cookies, es repetible con CSRF válido y no requiere sesión activa', async () => {
    const agent = request.agent(app);
    const xsrf = await getCsrf(agent);
    const login = await agent
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, xsrf)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });
    expect(login.status).toBe(200);
    const sessionXsrf = cookieValue(login, XSRF_COOKIE) ?? '';

    const logout = await agent
      .post('/api/auth/logout')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, sessionXsrf);
    expect(logout.status).toBe(204);
    for (const name of [SESSION_COOKIE, PRE_SESSION_COOKIE, XSRF_COOKIE]) {
      expect(cookieLine(logout, name)).toBeDefined();
      expect(cookieLine(logout, name)).toMatch(/Expires=Thu, 01 Jan 1970/i);
    }
    expect((await agent.get('/api/auth/me')).status).toBe(401);

    const newXsrf = await getCsrf(agent);
    expect((await agent.post('/api/auth/logout').set('Origin', ORIGIN)).status).toBe(403);
    const repeated = await agent
      .post('/api/auth/logout')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, newXsrf);
    expect(repeated.status).toBe(204);
  });

  it('rechaza CSRF ausente, desigual, HMAC inválido, otra sesión, pre-sesión caducada y origen ajeno', async () => {
    const agent = request.agent(app);
    const csrfResponse = await agent.get('/api/auth/csrf').set('Origin', ORIGIN);
    const xsrf = cookieValue(csrfResponse, XSRF_COOKIE) ?? '';
    const preSession = cookieValue(csrfResponse, PRE_SESSION_COOKIE) ?? '';
    expect(xsrf.length).toBeGreaterThan(0);
    expect(preSession.length).toBeGreaterThan(0);

    expect((await agent.post('/api/auth/register').set('Origin', ORIGIN).send({})).status).toBe(
      403,
    );
    const mismatch = await agent
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, `${xsrf}x`)
      .send({});
    expect(mismatch.status).toBe(403);
    expect(mismatch.body.error.code).toBe('CSRF_INVALID');

    const wrongOrigin = await agent
      .post('/api/auth/register')
      .set('Origin', 'https://externo.test')
      .set(XSRF_HEADER, xsrf)
      .send({});
    expect(wrongOrigin.status).toBe(403);
    expect(wrongOrigin.body.error.code).toBe('CSRF_INVALID');

    const crossSite = await agent
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set('Sec-Fetch-Site', 'cross-site')
      .set(XSRF_HEADER, xsrf)
      .send({});
    expect(crossSite.status).toBe(403);

    const withoutCookie = await request(app)
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, xsrf)
      .send({});
    expect(withoutCookie.status).toBe(403);

    const tampered = `${xsrf.slice(0, xsrf.lastIndexOf('.'))}.firma-manipulada`;
    const hmacInvalid = await agent
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, tampered)
      .set('Cookie', `${PRE_SESSION_COOKIE}=${preSession}; ${XSRF_COOKIE}=${tampered}`)
      .send({});
    expect(hmacInvalid.status).toBe(403);

    const otherAgent = request.agent(app);
    const otherXsrf = await getCsrf(otherAgent);
    const foreign = await agent
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, otherXsrf)
      .set('Cookie', `${PRE_SESSION_COOKIE}=${preSession}; ${XSRF_COOKIE}=${otherXsrf}`)
      .send({});
    expect(foreign.status).toBe(403);

    const csrfService = new CsrfService(config.auth);
    const expiredPre = jwt.sign({}, config.auth.csrfSecret, {
      algorithm: 'HS256',
      issuer: config.auth.issuer,
      audience: config.auth.audience,
      subject: 'nonce-caducado',
      jwtid: 'nonce-caducado',
      expiresIn: -10,
    });
    const expiredXsrf = csrfService.signXsrf('nonce-caducado');
    const expiredBinding = await request(app)
      .post('/api/auth/register')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, expiredXsrf)
      .set('Cookie', `${PRE_SESSION_COOKIE}=${expiredPre}; ${XSRF_COOKIE}=${expiredXsrf}`)
      .send({});
    expect(expiredBinding.status).toBe(403);

    const loginNoCsrf = await agent
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });
    expect(loginNoCsrf.status).toBe(403);

    // Token de pre-sesión no autentica rutas protegidas.
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('rota CSRF tras login ligándolo al jti e invalida la pre-sesión', async () => {
    const agent = request.agent(app);
    const preXsrf = await getCsrf(agent);
    const login = await agent
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf)
      .send({ email: 'user@proteccion.test', password: SEED_PASSWORD, captchaToken: 'token' });
    expect(login.status).toBe(200);
    const rotatedXsrf = cookieValue(login, XSRF_COOKIE) ?? '';
    expect(rotatedXsrf).not.toBe(preXsrf);

    const sessionToken = cookieValue(login, SESSION_COOKIE) ?? '';
    const claims = jwt.decode(sessionToken);
    if (typeof claims === 'string' || claims === null) throw new Error('JWT inválido');
    expect(rotatedXsrf.startsWith(String(claims.jti))).toBe(true);

    const withPreXsrf = await agent
      .post('/api/auth/logout')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf)
      .set('Cookie', `${SESSION_COOKIE}=${sessionToken}; ${XSRF_COOKIE}=${preXsrf}`);
    expect(withPreXsrf.status).toBe(403);

    const withRotated = await agent
      .post('/api/auth/logout')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, rotatedXsrf);
    expect(withRotated.status).toBe(204);
  });
});
