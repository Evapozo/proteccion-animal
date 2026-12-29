import { readFileSync } from 'node:fs';
import type { Express } from 'express';
import { Client } from 'pg';
import request, { type Agent, type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app_init/config_pipeline_express/configPipeline.js';
import { PostgresDBService } from '../../src/modules/_shared_/db/PostgresDBService.js';
import { XSRF_COOKIE, XSRF_HEADER } from '../../src/modules/_shared_/http/sessionCookies.js';
import { AppError } from '../../src/modules/_shared_/models/errors.js';
import type {
  CaptchaCheckContext,
  CaptchaService,
} from '../../src/modules/publicZone/auth/services/CaptchaService.js';
import { PasswordHasherService } from '../../src/modules/publicZone/auth/services/PasswordHasherService.js';
import { ADMIN_USERS_LOCK_KEY } from '../../src/modules/publicZone/auth/services/UsersService.js';
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig();
const ORIGIN = config.auth.appOrigin;
const TEST_PASSWORD = 'frase-de-prueba-usuarios-2026!';
const USER_KEYS = ['id', 'name', 'email', 'role', 'active', 'created_at', 'updated_at'].sort();

const captchaStub: CaptchaService & { mode: 'ok' | 'invalid' | 'down' } = {
  mode: 'ok',
  async verify(_context: CaptchaCheckContext) {
    if (this.mode === 'down') {
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }
    if (this.mode === 'invalid') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Verificación CAPTCHA inválida');
    }
  },
};

interface SeedUserSnapshot {
  readonly id: number;
  readonly role: string;
  readonly active: boolean;
}

interface LoggedUser {
  readonly agent: Agent;
  readonly xsrf: string;
  readonly id: number;
  readonly role: string;
  readonly active: boolean;
}

let ctx: TestDbContext;
let concurrentDb: PostgresDBService;
let app: Express;
let concurrentApp: Express;
let fixtureHash: string;
let seedSnapshot: SeedUserSnapshot[];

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

const SEED_PASSWORDS = seedPasswords();

async function getCsrf(agent: Agent | ReturnType<typeof request>): Promise<string> {
  const res = await agent.get('/api/auth/csrf').set('Origin', ORIGIN);
  expect(res.status).toBe(200);
  const value = cookieValue(res, XSRF_COOKIE);
  if (value === undefined) throw new Error('Falta cookie XSRF-TOKEN');
  return value;
}

async function loginAs(targetApp: Express, email: string, password: string): Promise<LoggedUser> {
  const agent = request.agent(targetApp);
  const preXsrf = await getCsrf(agent);
  const res = await agent
    .post('/api/auth/login')
    .set('Origin', ORIGIN)
    .set(XSRF_HEADER, preXsrf)
    .send({ email, password, captchaToken: 'token' });
  expect(res.status).toBe(200);
  expect(res.body.error).toBeUndefined();
  const rotated = cookieValue(res, XSRF_COOKIE);
  if (rotated === undefined) throw new Error('Falta XSRF rotado tras login');
  return {
    agent,
    xsrf: rotated,
    id: res.body.data.id,
    role: res.body.data.role,
    active: res.body.data.active,
  };
}

async function insertFixtureUser(
  email: string,
  role: 'USER' | 'VOLUNTEER' | 'ADMIN' = 'USER',
  active = true,
): Promise<number> {
  const result = await ctx.db.query<{ id: number }>(
    `INSERT INTO users (name, email, password_hash, role, active)
     VALUES ('Usuario Prueba', $1, $2, $3, $4) RETURNING id`,
    [email, fixtureHash, role, active],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('Fixture sin id');
  return id;
}

async function dbUser(id: number): Promise<{ role: string; active: boolean; updated_at: Date }> {
  const result = await ctx.db.query<{ role: string; active: boolean; updated_at: Date }>(
    'SELECT role, active, updated_at FROM users WHERE id = $1',
    [id],
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('Usuario ausente');
  return row;
}

async function activeAdminCount(): Promise<number> {
  const result = await ctx.db.query<{ total: number }>(
    "SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND active = TRUE",
  );
  return result.rows[0]?.total ?? 0;
}

async function connectRawClient(): Promise<Client> {
  const client = new Client({ connectionString: getTestDbConfig().connectionString });
  await client.connect();
  const dbName = await client.query<{ name: string }>('SELECT current_database() AS name');
  expect(dbName.rows[0]?.name).toBe('proteccion_animal_test');
  return client;
}

const LOCK_CLASS_ID = Number(BigInt(ADMIN_USERS_LOCK_KEY) >> 32n);
const LOCK_OBJ_ID = Number(BigInt(ADMIN_USERS_LOCK_KEY) & 0xffffffffn);

async function waitForTwoLockWaiters(deadlineMs = 8000): Promise<number> {
  const deadline = Date.now() + deadlineMs;
  let maxWaiters = 0;
  while (Date.now() < deadline) {
    const result = await concurrentDb.query<{ waiters: number }>(
      `SELECT count(DISTINCT l.pid)::int AS waiters
       FROM pg_locks l
       JOIN pg_stat_activity a ON a.pid = l.pid
       WHERE l.locktype = 'advisory'
         AND l.granted = FALSE
         AND l.objsubid = 1
         AND l.classid = $1
         AND l.objid = $2
         AND a.datname = current_database()`,
      [LOCK_CLASS_ID, LOCK_OBJ_ID],
    );
    maxWaiters = Math.max(maxWaiters, result.rows[0]?.waiters ?? 0);
    if (maxWaiters >= 2) return maxWaiters;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return maxWaiters;
}

beforeAll(async () => {
  ctx = await createTestDb();
  fixtureHash = await new PasswordHasherService().hash(TEST_PASSWORD);
  expect(SEED_PASSWORDS.get('admin@proteccion.test')).toBeDefined();
  expect(SEED_PASSWORDS.get('user@proteccion.test')).toBeDefined();
  expect(SEED_PASSWORDS.get('volunteer@proteccion.test')).toBeDefined();
  const snapshot = await ctx.db.query<SeedUserSnapshot>(
    "SELECT id, role, active FROM users WHERE email NOT LIKE '%@users-test.example' ORDER BY id",
  );
  seedSnapshot = snapshot.rows;
  expect(seedSnapshot.length).toBe(4);

  concurrentDb = new PostgresDBService({ ...getTestDbConfig(), max: 4 });
  concurrentApp = createApp(concurrentDb, { config, captchaService: captchaStub });
});

beforeEach(() => {
  app = createApp(ctx.db, { config, captchaService: captchaStub });
});

afterEach(async () => {
  for (const user of seedSnapshot) {
    await ctx.db.query('UPDATE users SET role = $1, active = $2 WHERE id = $3', [
      user.role,
      user.active,
      user.id,
    ]);
  }
  await ctx.db.query("DELETE FROM users WHERE email LIKE '%@users-test.example'");
});

afterAll(async () => {
  await concurrentDb.close();
  await ctx.close();
});

describe('A06 autorización, paginación y validación', () => {
  it('anónimo 401, USER/VOLUNTEER 403 y ADMIN 200 sin password_hash ni caché', async () => {
    const anonymousGet = await request(app).get('/api/users');
    expect(anonymousGet.status).toBe(401);
    expect(anonymousGet.body.error.code).toBe('UNAUTHENTICATED');
    expect(anonymousGet.headers['cache-control']).toBe('no-store');

    const anonymousAgent = request.agent(app);
    const preXsrf = await getCsrf(anonymousAgent);
    const anonymousPatch = await anonymousAgent
      .patch('/api/users/1')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf)
      .send({ active: false });
    expect(anonymousPatch.status).toBe(401);

    const withoutCsrf = await request(app).patch('/api/users/1').send({ active: false });
    expect(withoutCsrf.status).toBe(403);
    expect(withoutCsrf.body.error.code).toBe('CSRF_INVALID');

    const seedAdmin = seedSnapshot.find((user) => user.role === 'ADMIN');
    if (seedAdmin === undefined) throw new Error('Fixture ADMIN ausente');
    const targetId = seedSnapshot.find((user) => user.role === 'USER')?.id;
    if (targetId === undefined) throw new Error('Fixture USER ausente');

    for (const email of ['user@proteccion.test', 'volunteer@proteccion.test']) {
      const logged = await loginAs(app, email, SEED_PASSWORDS.get(email) ?? '');
      const list = await logged.agent.get('/api/users');
      expect(list.status).toBe(403);
      expect(list.body.error.code).toBe('FORBIDDEN');
      expect(list.headers['cache-control']).toBe('no-store');
      const patch = await logged.agent
        .patch(`/api/users/${targetId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, logged.xsrf)
        .send({ active: false });
      expect(patch.status).toBe(403);
      expect(patch.body.error.code).toBe('FORBIDDEN');
    }

    const admin = await loginAs(
      app,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const list = await admin.agent.get('/api/users');
    expect(list.status).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body.pagination).toEqual({ limit: 20, offset: 0, total: 4 });
    expect(list.body.data).toHaveLength(4);
    expect(list.body.data.map((user: { id: number }) => user.id)).toEqual(
      seedSnapshot.map((user) => user.id),
    );
    for (const user of list.body.data) {
      expect(Object.keys(user).sort()).toEqual(USER_KEYS);
      expect(user).not.toHaveProperty('password_hash');
      expect(typeof user.created_at).toBe('string');
      expect(typeof user.updated_at).toBe('string');
    }
    expect(JSON.stringify(list.body)).not.toContain('$2');
    expect(JSON.stringify(list.body)).not.toContain('password');
    expect(admin.role).toBe('ADMIN');
    expect(seedAdmin.id).toBe(admin.id);
  });

  it('paginación con limit/offset, orden id ASC y rechazo de query inválida', async () => {
    const admin = await loginAs(
      app,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const ids = seedSnapshot.map((user) => user.id);

    const page = await admin.agent.get('/api/users?limit=2&offset=1');
    expect(page.status).toBe(200);
    expect(page.body.data.map((user: { id: number }) => user.id)).toEqual([ids[1], ids[2]]);
    expect(page.body.pagination).toEqual({ limit: 2, offset: 1, total: 4 });

    const maxLimit = await admin.agent.get('/api/users?limit=100');
    expect(maxLimit.status).toBe(200);
    expect(maxLimit.body.data).toHaveLength(4);
    expect(maxLimit.body.pagination).toEqual({ limit: 100, offset: 0, total: 4 });

    const emptyPage = await admin.agent.get('/api/users?offset=10000');
    expect(emptyPage.status).toBe(200);
    expect(emptyPage.body.data).toEqual([]);
    expect(emptyPage.body.pagination).toEqual({ limit: 20, offset: 10000, total: 4 });

    const invalidQueries = [
      'limit=0',
      'limit=101',
      'offset=-1',
      'offset=10001',
      'limit=abc',
      'limit=1.5',
      'limit=',
      'offset=%201',
      'extra=1',
      'limit=1&limit=2',
      'limit[]=1',
    ];
    for (const query of invalidQueries) {
      const res = await admin.agent.get(`/api/users?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.error.code, query).toBe('VALIDATION_ERROR');
    }
  });

  it('PATCH valida ID y body estrictamente, exige CSRF y devuelve 404 para inexistente', async () => {
    const admin = await loginAs(
      app,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const targetId = await insertFixtureUser('validacion@users-test.example');
    const patch = (path: string, body: object | string) =>
      admin.agent
        .patch(path)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .set('Content-Type', 'application/json')
        .send(body);

    for (const badId of ['0', '-1', 'abc', '2147483648', '1.5', '%201']) {
      const res = await patch(`/api/users/${badId}`, { active: false });
      expect(res.status, badId).toBe(400);
      expect(res.body.error.code, badId).toBe('VALIDATION_ERROR');
    }

    const missing = await patch('/api/users/2147483647', { active: false });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const invalidBodies: (object | string)[] = [
      {},
      { name: 'Otro' },
      { role: 'SUPERADMIN' },
      { active: 'false' },
      { role: null },
      { active: null },
      { role: 'USER', active: false, extra: true },
      '{"active":true,"active":false}',
      '{mal-json',
    ];
    for (const body of invalidBodies) {
      const res = await patch(`/api/users/${targetId}`, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code, JSON.stringify(body)).toBe('VALIDATION_ERROR');
    }

    const noCsrf = await admin.agent
      .patch(`/api/users/${targetId}`)
      .set('Origin', ORIGIN)
      .send({ active: false });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const validPatch = await patch(`/api/users/${targetId}`, { active: true });
    expect(validPatch.status).toBe(200);
    const badOrigin = await admin.agent
      .patch(`/api/users/${targetId}`)
      .set('Origin', 'https://externo.test')
      .set(XSRF_HEADER, admin.xsrf)
      .send({ role: 'ADMIN' });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('CSRF_INVALID');

    expect((await dbUser(targetId)).role).toBe('USER');
    expect((await dbUser(targetId)).active).toBe(true);
    expect((await dbUser(targetId)).updated_at).toBeInstanceOf(Date);
  });
});

describe('A06 cambios permitidos y último ADMIN', () => {
  it('aplica role/active, actualiza updated_at y surte efecto en peticiones siguientes', async () => {
    const admin = await loginAs(
      app,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const targetId = await insertFixtureUser('cambios@users-test.example');
    const createdAt = (await dbUser(targetId)).updated_at;

    const patch = (body: object) =>
      admin.agent
        .patch(`/api/users/${targetId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .send(body);

    const promote = await patch({ role: 'VOLUNTEER' });
    expect(promote.status).toBe(200);
    expect(promote.headers['cache-control']).toBe('no-store');
    expect(Object.keys(promote.body.data).sort()).toEqual(USER_KEYS);
    expect(promote.body.data).toMatchObject({ id: targetId, role: 'VOLUNTEER', active: true });
    expect(new Date(promote.body.data.updated_at).getTime()).toBeGreaterThanOrEqual(
      createdAt.getTime(),
    );
    expect(promote.body.data).not.toHaveProperty('password_hash');
    expect(await dbUser(targetId)).toMatchObject({ role: 'VOLUNTEER', active: true });

    const deactivate = await patch({ active: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data).toMatchObject({ role: 'VOLUNTEER', active: false });
    expect(await dbUser(targetId)).toMatchObject({ role: 'VOLUNTEER', active: false });

    const both = await patch({ role: 'USER', active: true });
    expect(both.status).toBe(200);
    expect(both.body.data).toMatchObject({ role: 'USER', active: true });
    expect(await dbUser(targetId)).toMatchObject({ role: 'USER', active: true });

    // El rol y active leídos de DB en cada petición cambian el acceso de la misma sesión.
    const self = await loginAs(app, 'cambios@users-test.example', TEST_PASSWORD);
    expect((await self.agent.get('/api/users')).status).toBe(403);
    expect((await patch({ role: 'ADMIN' })).status).toBe(200);
    expect((await self.agent.get('/api/users')).status).toBe(200);
    expect((await patch({ active: false })).status).toBe(200);
    expect((await self.agent.get('/api/users')).status).toBe(401);
  });

  it('protege el último ADMIN activo con 409 frente a desactivación y degradación', async () => {
    const admin = await loginAs(
      app,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const seedAdminId = admin.id;
    expect(await activeAdminCount()).toBe(1);

    const patch = (id: number, body: object) =>
      admin.agent
        .patch(`/api/users/${id}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .send(body);

    const deactivateOnly = await patch(seedAdminId, { active: false });
    expect(deactivateOnly.status).toBe(409);
    expect(deactivateOnly.body.error.code).toBe('CONFLICT');
    expect(await dbUser(seedAdminId)).toMatchObject({ role: 'ADMIN', active: true });

    const demoteOnly = await patch(seedAdminId, { role: 'USER' });
    expect(demoteOnly.status).toBe(409);
    expect(demoteOnly.body.error.code).toBe('CONFLICT');
    expect(await dbUser(seedAdminId)).toMatchObject({ role: 'ADMIN', active: true });

    const secondId = await insertFixtureUser('segundo@users-test.example');
    expect((await patch(secondId, { role: 'ADMIN' })).status).toBe(200);
    expect(await activeAdminCount()).toBe(2);

    expect((await patch(secondId, { active: false })).status).toBe(200);
    expect(await activeAdminCount()).toBe(1);
    expect((await patch(seedAdminId, { active: false })).status).toBe(409);
    expect((await patch(seedAdminId, { role: 'VOLUNTEER' })).status).toBe(409);

    expect((await patch(secondId, { active: true })).status).toBe(200);
    const secondAdmin = await loginAs(app, 'segundo@users-test.example', TEST_PASSWORD);
    expect((await patch(seedAdminId, { role: 'USER' })).status).toBe(200);
    expect(await activeAdminCount()).toBe(1);
    const lastAdminConflict = await secondAdmin.agent
      .patch(`/api/users/${secondId}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, secondAdmin.xsrf)
      .send({ active: false });
    expect(lastAdminConflict.status).toBe(409);
    expect(lastAdminConflict.body.error.code).toBe('CONFLICT');
    expect(await dbUser(secondId)).toMatchObject({ role: 'ADMIN', active: true });
  });
});

describe('A06 concurrencia real con dos conexiones PostgreSQL', () => {
  it('dos ADMIN se desactivan simultáneamente: solapamiento comprobado, queda uno y actor revalidado', async () => {
    const secondId = await insertFixtureUser('concurrente-desactivar@users-test.example', 'ADMIN');
    const adminA = await loginAs(
      concurrentApp,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const adminB = await loginAs(
      concurrentApp,
      'concurrente-desactivar@users-test.example',
      TEST_PASSWORD,
    );
    expect(await activeAdminCount()).toBe(2);

    const holder = await connectRawClient();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_USERS_LOCK_KEY]);

      const patchA = adminA.agent
        .patch(`/api/users/${secondId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminA.xsrf)
        .send({ active: false });
      const patchB = adminB.agent
        .patch(`/api/users/${adminA.id}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminB.xsrf)
        .send({ active: false });

      const resultsPromise = Promise.all([patchA, patchB]);
      const overlapWaiters = await waitForTwoLockWaiters();
      expect(
        overlapWaiters,
        'Ambas peticiones deben solaparse esperando el bloqueo global',
      ).toBeGreaterThanOrEqual(2);

      await holder.query('COMMIT');
      const [resA, resB] = await resultsPromise;
      expect([resA.status, resB.status].sort()).toEqual([200, 401]);

      const winner = resA.status === 200 ? adminA.id : adminB.id;
      const loser = resA.status === 200 ? secondId : adminA.id;
      expect(await activeAdminCount()).toBe(1);
      expect(await dbUser(winner)).toMatchObject({ role: 'ADMIN', active: true });
      expect(await dbUser(loser)).toMatchObject({ role: 'ADMIN', active: false });
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // La transacción ya fue confirmada o revertida.
      }
      await holder.end();
    }
  });

  it('dos ADMIN se degradan a sí mismos simultáneamente: la invariante bloquea la última degradación', async () => {
    const secondId = await insertFixtureUser('concurrente-degradar@users-test.example', 'ADMIN');
    const adminA = await loginAs(
      concurrentApp,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const adminB = await loginAs(
      concurrentApp,
      'concurrente-degradar@users-test.example',
      TEST_PASSWORD,
    );
    expect(await activeAdminCount()).toBe(2);

    const holder = await connectRawClient();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_USERS_LOCK_KEY]);

      const patchA = adminA.agent
        .patch(`/api/users/${adminA.id}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminA.xsrf)
        .send({ role: 'USER' });
      const patchB = adminB.agent
        .patch(`/api/users/${secondId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminB.xsrf)
        .send({ role: 'USER' });

      const resultsPromise = Promise.all([patchA, patchB]);
      const overlapWaiters = await waitForTwoLockWaiters();
      expect(
        overlapWaiters,
        'Ambas peticiones deben solaparse esperando el bloqueo global',
      ).toBeGreaterThanOrEqual(2);

      await holder.query('COMMIT');
      const [resA, resB] = await resultsPromise;
      expect([resA.status, resB.status].sort()).toEqual([200, 409]);
      expect(await activeAdminCount()).toBe(1);
      const demoted = resA.status === 200 ? adminA.id : secondId;
      const remaining = resA.status === 200 ? secondId : adminA.id;
      expect(await dbUser(demoted)).toMatchObject({ role: 'USER', active: true });
      expect(await dbUser(remaining)).toMatchObject({ role: 'ADMIN', active: true });
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // La transacción ya fue confirmada o revertida.
      }
      await holder.end();
    }
  });

  it('dos ADMIN se degradan mutuamente: el segundo revalida su rol dentro de la transacción y recibe 403', async () => {
    const secondId = await insertFixtureUser('concurrente-rol@users-test.example', 'ADMIN');
    const adminA = await loginAs(
      concurrentApp,
      'admin@proteccion.test',
      SEED_PASSWORDS.get('admin@proteccion.test') ?? '',
    );
    const adminB = await loginAs(
      concurrentApp,
      'concurrente-rol@users-test.example',
      TEST_PASSWORD,
    );
    expect(await activeAdminCount()).toBe(2);

    const holder = await connectRawClient();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_USERS_LOCK_KEY]);

      const patchA = adminA.agent
        .patch(`/api/users/${secondId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminA.xsrf)
        .send({ role: 'USER' });
      const patchB = adminB.agent
        .patch(`/api/users/${adminA.id}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminB.xsrf)
        .send({ role: 'USER' });

      const resultsPromise = Promise.all([patchA, patchB]);
      const overlapWaiters = await waitForTwoLockWaiters();
      expect(
        overlapWaiters,
        'Ambas peticiones deben solaparse esperando el bloqueo global',
      ).toBeGreaterThanOrEqual(2);

      await holder.query('COMMIT');
      const [resA, resB] = await resultsPromise;
      expect([resA.status, resB.status].sort()).toEqual([200, 403]);
      expect(await activeAdminCount()).toBe(1);
      const demoted = resA.status === 200 ? secondId : adminA.id;
      const remaining = resA.status === 200 ? adminA.id : secondId;
      expect(await dbUser(demoted)).toMatchObject({ role: 'USER', active: true });
      expect(await dbUser(remaining)).toMatchObject({ role: 'ADMIN', active: true });
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // La transacción ya fue confirmada o revertida.
      }
      await holder.end();
    }
  });
});
