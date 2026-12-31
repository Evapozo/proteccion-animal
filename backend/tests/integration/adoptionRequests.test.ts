import { readFileSync } from 'node:fs';
import type { Express } from 'express';
import { Client, type PoolClient, type QueryResultRow } from 'pg';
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
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig({
  auth: {
    ...makeTestConfig().auth,
    rateLimit: {
      ...makeTestConfig().auth.rateLimit,
      registerIpMax: 100,
      loginIpMax: 100,
      loginAccountMaxFailures: 100,
    },
  },
});
const ORIGIN = config.auth.appOrigin;

const captchaStub: CaptchaService & {
  mode: 'ok' | 'invalid' | 'down';
  lastAction: CaptchaCheckContext['action'] | undefined;
} = {
  mode: 'ok',
  async verify(context: CaptchaCheckContext) {
    captchaStub.lastAction = context.action;
    if (this.mode === 'down') {
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }
    if (this.mode === 'invalid') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Verificación CAPTCHA inválida');
    }
  },
  lastAction: undefined,
};

interface AnimalSnapshot {
  readonly id: number;
  readonly name: string;
  readonly species: string;
  readonly breed: string;
  readonly age: number;
  readonly sex: string;
  readonly status: string;
  readonly description: string | null;
  readonly image_url: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly archived_at: Date | null;
}
interface RequestSnapshot {
  readonly id: number;
  readonly animal_id: number;
  readonly user_id: number;
  readonly status: string;
  readonly admin_notes: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}
interface HistorySnapshot {
  readonly id: number;
  readonly request_id: number;
  readonly actor_id: number | null;
  readonly previous_status: string | null;
  readonly new_status: string;
  readonly reason: string;
  readonly created_at: Date;
}

interface LoggedUser {
  readonly agent: Agent;
  readonly xsrf: string;
  readonly id: number;
}

let ctx: TestDbContext;
let appDb: PostgresDBService;
let app: Express;
let animalSnapshot: AnimalSnapshot[];
let requestSnapshot: RequestSnapshot[];
let historySnapshot: HistorySnapshot[];

function setCookies(res: Response): string[] {
  const raw: unknown = res.headers['set-cookie'];
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') return [raw];
  return [];
}
function cookieValue(res: Response, name: string): string | undefined {
  for (const cookie of setCookies(res)) {
    if (cookie.startsWith(`${name}=`)) return cookie.slice(name.length + 1).split(';')[0];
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
  const rotated = cookieValue(res, XSRF_COOKIE);
  if (rotated === undefined) throw new Error('Falta XSRF rotado');
  return { agent, xsrf: rotated, id: res.body.data.id };
}
async function loginSeed(targetApp: Express, email: string): Promise<LoggedUser> {
  const password = SEED_PASSWORDS.get(email);
  if (password === undefined) throw new Error('Password de fixture ausente');
  return loginAs(targetApp, email, password);
}

async function createAnimal(
  admin: LoggedUser,
  overrides: Record<string, unknown> = {},
): Promise<Response> {
  return admin.agent
    .post('/api/animals')
    .set('Origin', ORIGIN)
    .set(XSRF_HEADER, admin.xsrf)
    .send({
      name: 'Animal Prueba',
      species: 'Cat',
      breed: 'Mixed',
      age: 2,
      sex: 'Female',
      description: null,
      image_url: null,
      ...overrides,
    });
}

async function dbRequest(id: number) {
  const r = await ctx.db.query<{
    id: number;
    animal_id: number;
    user_id: number;
    status: string;
    admin_notes: string | null;
  }>('SELECT id, animal_id, user_id, status, admin_notes FROM adoption_requests WHERE id = $1', [
    id,
  ]);
  return r.rows[0];
}
async function dbAnimal(id: number) {
  const r = await ctx.db.query<{ id: number; status: string; archived_at: Date | null }>(
    'SELECT id, status, archived_at FROM animals WHERE id = $1',
    [id],
  );
  return r.rows[0];
}
async function historyRows(requestId: number) {
  const r = await ctx.db.query<{
    request_id: number;
    actor_id: number | null;
    previous_status: string | null;
    new_status: string;
    reason: string;
  }>(
    'SELECT request_id, actor_id, previous_status, new_status, reason FROM adoption_request_history WHERE request_id = $1 ORDER BY created_at ASC, id ASC',
    [requestId],
  );
  return r.rows;
}

async function waitForBlockedConnections(holderPid: number, expectedCount = 2): Promise<void> {
  const deadline = Date.now() + 8000;
  let blockedPids = new Set<number>();
  while (Date.now() < deadline) {
    const waiters = await ctx.db.query<{ pid: number }>(
      `WITH RECURSIVE lock_chains(waiter_pid, blocking_pid, path) AS (
         SELECT activity.pid, blocker.pid, ARRAY[activity.pid, blocker.pid]::int[]
         FROM pg_stat_activity AS activity
         CROSS JOIN LATERAL unnest(pg_blocking_pids(activity.pid)) AS blocker(pid)
         WHERE activity.pid <> $1 AND activity.wait_event_type = 'Lock'
         UNION ALL
         SELECT chain.waiter_pid, blocker.pid, chain.path || blocker.pid
         FROM lock_chains AS chain
         CROSS JOIN LATERAL unnest(pg_blocking_pids(chain.blocking_pid)) AS blocker(pid)
         WHERE chain.blocking_pid <> $1 AND blocker.pid <> ALL(chain.path)
       )
       SELECT DISTINCT waiter_pid AS pid
       FROM lock_chains
       WHERE blocking_pid = $1`,
      [holderPid],
    );
    blockedPids = new Set(waiters.rows.map((row) => row.pid));
    if (blockedPids.size >= expectedCount) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  expect(blockedPids.size).toBeGreaterThanOrEqual(expectedCount);
}

function failOnQuery(client: PoolClient, failAt: number): PoolClient {
  let executed = 0;
  const wrapped = Object.create(client) as PoolClient;
  wrapped.query = ((text: string, params?: unknown[]) => {
    executed += 1;
    if (executed === failAt) throw new Error('Fallo inyectado en mitad de la transacción');
    return client.query(text, params);
  }) as PoolClient['query'];
  return wrapped;
}
function createFailingApp(failAt: number): Express {
  const failingDb = {
    query: <T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) =>
      ctx.db.query<T>(text, params),
    withTransaction: <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> =>
      ctx.db.withTransaction((client) => fn(failOnQuery(client, failAt))),
    close: () => ctx.close(),
  };
  return createApp(failingDb, { config, captchaService: captchaStub });
}

beforeAll(async () => {
  ctx = await createTestDb();
  // Clean leftovers from prior failed runs but keep seed.
  await ctx.db.query(
    `DELETE FROM adoption_request_history WHERE request_id IN (SELECT id FROM adoption_requests WHERE animal_id > 4 OR user_id > 4)`,
  );
  await ctx.db.query('DELETE FROM adoption_requests WHERE animal_id > 4 OR user_id > 4');
  await ctx.db.query('DELETE FROM animals WHERE id > 4');
  await ctx.db.query("DELETE FROM users WHERE email LIKE '%@adopt-test.example'");
  animalSnapshot = (
    await ctx.db.query<AnimalSnapshot>(
      `SELECT id,name,species,breed,age,sex,status,description,image_url,created_at,updated_at,archived_at FROM animals ORDER BY id ASC`,
    )
  ).rows;
  requestSnapshot = (
    await ctx.db.query<RequestSnapshot>(
      `SELECT id,animal_id,user_id,status,admin_notes,created_at,updated_at FROM adoption_requests ORDER BY id ASC`,
    )
  ).rows;
  historySnapshot = (
    await ctx.db.query<HistorySnapshot>(
      `SELECT id,request_id,actor_id,previous_status,new_status,reason,created_at FROM adoption_request_history ORDER BY id ASC`,
    )
  ).rows;
  expect(animalSnapshot.length).toBe(4);
  expect(requestSnapshot.length).toBe(2);
  expect(historySnapshot.length).toBe(3);
});

beforeEach(() => {
  captchaStub.mode = 'ok';
  captchaStub.lastAction = undefined;
  appDb = new PostgresDBService({ ...getTestDbConfig(), max: 4 });
  app = createApp(appDb, { config, captchaService: captchaStub });
});

afterEach(async () => {
  await appDb.close();
  const historyIds = historySnapshot.map((r) => r.id);
  const requestIds = requestSnapshot.map((r) => r.id);
  const animalIds = animalSnapshot.map((r) => r.id);
  await ctx.db.query('DELETE FROM adoption_request_history WHERE id <> ALL($1::int[])', [
    historyIds,
  ]);
  await ctx.db.query('DELETE FROM adoption_requests WHERE id <> ALL($1::int[])', [requestIds]);
  await ctx.db.query('DELETE FROM animals WHERE id <> ALL($1::int[])', [animalIds]);
  await ctx.db.query("DELETE FROM users WHERE email LIKE '%@adopt-test.example'");
  for (const row of animalSnapshot) {
    await ctx.db.query(
      `UPDATE animals SET name=$2,species=$3,breed=$4,age=$5,sex=$6,status=$7,description=$8,image_url=$9,created_at=$10,updated_at=$11,archived_at=$12 WHERE id=$1`,
      [
        row.id,
        row.name,
        row.species,
        row.breed,
        row.age,
        row.sex,
        row.status,
        row.description,
        row.image_url,
        row.created_at,
        row.updated_at,
        row.archived_at,
      ],
    );
  }
  for (const row of requestSnapshot) {
    await ctx.db.query(
      `UPDATE adoption_requests SET status=$2,admin_notes=$3,created_at=$4,updated_at=$5 WHERE id=$1`,
      [row.id, row.status, row.admin_notes, row.created_at, row.updated_at],
    );
  }
});

afterAll(async () => {
  await ctx.close();
});
describe('D02 crear solicitud de adopción', () => {
  it('USER crea solicitud PENDING con historial CREATED; no expone campos admin ni acepta user_id/motivation', async () => {
    const user = await loginSeed(app, 'user@proteccion.test');
    const res = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 2, captchaToken: 'token-ok' });

    expect(res.status).toBe(201);
    expect(captchaStub.lastAction).toBe('adoption_request');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toMatchObject({ animal_id: 2, user_id: user.id, status: 'PENDING' });
    expect(Object.keys(res.body.data).sort()).toEqual(
      ['animal_id', 'created_at', 'id', 'status', 'updated_at', 'user_id'].sort(),
    );
    expect(res.body.data).not.toHaveProperty('admin_notes');
    expect(res.body.data).not.toHaveProperty('applicant');

    const row = await dbRequest(res.body.data.id);
    expect(row).toMatchObject({
      animal_id: 2,
      user_id: user.id,
      status: 'PENDING',
      admin_notes: null,
    });

    expect(await historyRows(res.body.data.id)).toEqual([
      {
        request_id: res.body.data.id,
        actor_id: user.id,
        previous_status: null,
        new_status: 'PENDING',
        reason: 'CREATED',
      },
    ]);
  });

  it('limita 10 solicitudes por hora y cuenta, con 429/Retry-After y cuentas independientes', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const user2 = await loginSeed(app, 'user2@proteccion.test');

    for (let index = 0; index < 10; index += 1) {
      const animal = await createAnimal(admin, { name: `Rate limit ${index}` });
      expect(animal.status).toBe(201);
      const created = await user.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user.xsrf)
        .send({ animal_id: animal.body.data.id, captchaToken: 'token-ok' });
      expect(created.status).toBe(201);
    }

    const blockedAnimal = await createAnimal(admin, { name: 'Rate limit bloqueada' });
    expect(blockedAnimal.status).toBe(201);
    const blocked = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: blockedAnimal.body.data.id, captchaToken: 'token-ok' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(3600);

    const independentAnimal = await createAnimal(admin, { name: 'Rate limit independiente' });
    expect(independentAnimal.status).toBe(201);
    const independent = await user2.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user2.xsrf)
      .send({ animal_id: independentAnimal.body.data.id, captchaToken: 'token-ok' });
    expect(independent.status).toBe(201);
  });

  it('valida auth/rol/CSRF/CAPTCHA/body y rechaza campos extra', async () => {
    const user = await loginSeed(app, 'user@proteccion.test');
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const volunteer = await loginSeed(app, 'volunteer@proteccion.test');

    const noCsrf = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const noAuth = await request(app)
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(noAuth.status).toBe(403); // CSRF before auth on /api, but no csrf cookie/header -> 403 CSRF_INVALID
    expect(noAuth.body.error.code).toBe('CSRF_INVALID');

    // with csrf but no session
    const anon = request.agent(app);
    const anonXsrf = await getCsrf(anon);
    const anonRes = await anon
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, anonXsrf)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(anonRes.status).toBe(401);

    const adminRes = await admin.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(adminRes.status).toBe(403);

    const volRes = await volunteer.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, volunteer.xsrf)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(volRes.status).toBe(403);

    captchaStub.mode = 'invalid';
    const badCaptcha = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 2, captchaToken: 'bad' });
    expect(badCaptcha.status).toBe(400);
    expect(badCaptcha.body.error.code).toBe('VALIDATION_ERROR');
    captchaStub.mode = 'down';
    const downCaptcha = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 2, captchaToken: 'bad' });
    expect(downCaptcha.status).toBe(503);
    captchaStub.mode = 'ok';

    const badBodies = [
      {},
      { animal_id: 2 },
      { captchaToken: 't' },
      { animal_id: 2, captchaToken: 't', motivation: 'quiero' },
      { animal_id: 2, captchaToken: 't', user_id: 1 },
      { animal_id: '2', captchaToken: 't' },
      { animal_id: 0, captchaToken: 't' },
      { animal_id: -1, captchaToken: 't' },
      { animal_id: 2, captchaToken: '' },
      { animal_id: 2, captchaToken: '   ' },
    ];
    for (const body of badBodies) {
      const r = await user.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user.xsrf)
        .send(body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rechaza animal inexistente/archivado con 404 y animal no disponible/duplicado activo con 409', async () => {
    const user = await loginSeed(app, 'user@proteccion.test');
    const admin = await loginSeed(app, 'admin@proteccion.test');

    const missing = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 999999, captchaToken: 't' });
    expect(missing.status).toBe(404);

    // archive animal 3
    const archived = await admin.agent
      .delete('/api/animals/3')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(archived.status).toBe(204);
    const onArchived = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 3, captchaToken: 't' });
    expect(onArchived.status).toBe(404);

    // make animal 4 adopted
    await ctx.db.query("UPDATE animals SET status = 'ADOPTED' WHERE id = 4");
    const adopted = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 4, captchaToken: 't' });
    expect(adopted.status).toBe(409);

    // duplicate active: user already has PENDING/IN_REVIEW for animal 1 in seed
    const dup = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 1, captchaToken: 't' });
    expect(dup.status).toBe(409);
  });
});
describe('D03 listados y privacidad', () => {
  it('USER solo ve sus solicitudes; VOLUNTEER 403; ADMIN ve todas y DTOs contienen solo campos permitidos', async () => {
    const user = await loginSeed(app, 'user@proteccion.test');
    const volunteer = await loginSeed(app, 'volunteer@proteccion.test');
    const admin = await loginSeed(app, 'admin@proteccion.test');

    const mine = await user.agent.get('/api/adoption-requests');
    expect(mine.status).toBe(200);
    expect(mine.body.pagination.total).toBe(1);
    expect(mine.body.data).toHaveLength(1);
    for (const row of mine.body.data) {
      expect(row.user_id).toBe(user.id);
      expect(Object.keys(row).sort()).toEqual(
        ['animal_id', 'created_at', 'id', 'status', 'updated_at', 'user_id'].sort(),
      );
      expect(row).not.toHaveProperty('admin_notes');
      expect(row).not.toHaveProperty('applicant');
    }

    const vol = await volunteer.agent.get('/api/adoption-requests');
    expect(vol.status).toBe(403);

    const all = await admin.agent.get('/api/adoption-requests');
    expect(all.status).toBe(200);
    expect(all.body.pagination.total).toBe(2);
    for (const row of all.body.data) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'admin_notes',
          'animal_id',
          'applicant',
          'created_at',
          'id',
          'status',
          'updated_at',
          'user_id',
        ].sort(),
      );
      expect(row.applicant).toMatchObject({ id: row.user_id });
      expect(Object.keys(row.applicant).sort()).toEqual(['email', 'id', 'name'].sort());
      expect(row.applicant).not.toHaveProperty('password_hash');
    }

    const filtered = await admin.agent.get('/api/adoption-requests?status=PENDING');
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.every((r: { status: string }) => r.status === 'PENDING')).toBe(true);
  });
});

describe('D03/D04 historial y transiciones', () => {
  it('titular ve su historial sin actor_id/admin_notes; otro usuario recibe 404; voluntario 403', async () => {
    const user = await loginSeed(app, 'user@proteccion.test');
    const other = await loginSeed(app, 'user2@proteccion.test');
    const volunteer = await loginSeed(app, 'volunteer@proteccion.test');
    const admin = await loginSeed(app, 'admin@proteccion.test');

    const own = await user.agent.get('/api/adoption-requests/1/history');
    expect(own.status).toBe(200);
    expect(own.body.data.length).toBeGreaterThanOrEqual(1);
    for (const row of own.body.data) {
      expect(Object.keys(row).sort()).toEqual(
        ['created_at', 'id', 'new_status', 'previous_status', 'reason', 'request_id'].sort(),
      );
      expect(row).not.toHaveProperty('actor_id');
      expect(row).not.toHaveProperty('admin_notes');
    }

    const otherRes = await other.agent.get('/api/adoption-requests/1/history');
    expect(otherRes.status).toBe(404);

    const vol = await volunteer.agent.get('/api/adoption-requests/1/history');
    expect(vol.status).toBe(403);

    const adminRes = await admin.agent.get('/api/adoption-requests/1/history');
    expect(adminRes.status).toBe(200);
    for (const row of adminRes.body.data) {
      expect(Object.keys(row)).toContain('actor_id');
    }
  });

  it('transiciones válidas y rechazos: PENDING->IN_REVIEW->APPROVED/REJECTED; PENDING->APPROVED 409; CLOSED por cliente 400; terminales 409', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    // create fresh request on animal 2
    const user = await loginSeed(app, 'user@proteccion.test');
    const created = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: 2, captchaToken: 't' });
    expect(created.status).toBe(201);
    const id = created.body.data.id as number;

    const badDirectApprove = await admin.agent
      .patch(`/api/adoption-requests/${id}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'APPROVED' });
    expect(badDirectApprove.status).toBe(409);

    const toReview = await admin.agent
      .patch(`/api/adoption-requests/${id}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW', admin_notes: 'Nota interna' });
    expect(toReview.status).toBe(200);
    expect(toReview.body.data.status).toBe('IN_REVIEW');
    expect(toReview.body.data.admin_notes).toBe('Nota interna');

    const closedByClient = await admin.agent
      .patch(`/api/adoption-requests/${id}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'CLOSED' });
    expect(closedByClient.status).toBe(400);

    const reject = await admin.agent
      .patch(`/api/adoption-requests/${id}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'REJECTED' });
    expect(reject.status).toBe(200);
    expect(reject.body.data.status).toBe('REJECTED');

    const terminal = await admin.agent
      .patch(`/api/adoption-requests/${id}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });
    expect(terminal.status).toBe(409);

    const h = await historyRows(id);
    expect(h.map((r) => [r.previous_status, r.new_status, r.reason])).toEqual([
      [null, 'PENDING', 'CREATED'],
      ['PENDING', 'IN_REVIEW', 'TRANSITION'],
      ['IN_REVIEW', 'REJECTED', 'TRANSITION'],
    ]);
  });
});
describe('D05 aprobación y efectos atómicos', () => {
  it('aprueba una IN_REVIEW: animal ADOPTED, solo una APPROVED, cierra otras abiertas con OTHER_APPROVED, conserva REJECTED', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    // Prepare fresh animal and requests
    const animalRes = await createAnimal(admin, { name: 'Aprobar' });
    const animalId = animalRes.body.data.id as number;

    // Create two open requests from different users (user and user2) and one rejected.
    const reqA = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    expect(reqA.status).toBe(201);
    const user2 = await loginSeed(app, 'user2@proteccion.test');
    const reqB = await user2.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user2.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    expect(reqB.status).toBe(201);

    // Move both to IN_REVIEW? only one can be approved; but we need other open to be closed.
    const idA = reqA.body.data.id as number;
    const idB = reqB.body.data.id as number;
    expect(
      (
        await admin.agent
          .patch(`/api/adoption-requests/${idA}/status`)
          .set('Origin', ORIGIN)
          .set(XSRF_HEADER, admin.xsrf)
          .send({ status: 'IN_REVIEW' })
      ).status,
    ).toBe(200);
    // leave B as PENDING (open) to verify it gets closed too.
    // create a rejected request on another animal? easier: create a rejected request for same animal is not possible due to unique active constraint; so create on different animal then conceptually N/A.
    // Instead verify REJECTED remains by creating separate case.
    // Approve A
    const approve = await admin.agent
      .patch(`/api/adoption-requests/${idA}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'APPROVED', admin_notes: 'Apta' });
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe('APPROVED');
    expect(approve.body.data.admin_notes).toBe('Apta');

    expect((await dbAnimal(animalId))?.status).toBe('ADOPTED');
    expect((await dbRequest(idA))?.status).toBe('APPROVED');
    expect((await dbRequest(idB))?.status).toBe('CLOSED');

    const hA = await historyRows(idA);
    expect(hA.map((r) => [r.previous_status, r.new_status, r.reason, r.actor_id])).toEqual([
      [null, 'PENDING', 'CREATED', user.id],
      ['PENDING', 'IN_REVIEW', 'TRANSITION', admin.id],
      ['IN_REVIEW', 'APPROVED', 'TRANSITION', admin.id],
    ]);
    const hB = await historyRows(idB);
    expect(hB.map((r) => [r.previous_status, r.new_status, r.reason, r.actor_id])).toEqual([
      [null, 'PENDING', 'CREATED', user2.id],
      ['PENDING', 'CLOSED', 'OTHER_APPROVED', admin.id],
    ]);
  });

  it('no cambia solicitudes REJECTED al aprobar otra; no reabre adopción aprobada', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const user2 = await loginSeed(app, 'user2@proteccion.test');
    const animalRes = await createAnimal(admin, { name: 'Aprobar2' });
    const animalId = animalRes.body.data.id as number;

    // rejected request (user)
    const r1 = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    const id1 = r1.body.data.id as number;
    await admin.agent
      .patch(`/api/adoption-requests/${id1}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });
    await admin.agent
      .patch(`/api/adoption-requests/${id1}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'REJECTED' });

    // approved request (user2)
    const r2 = await user2.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user2.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    const id2 = r2.body.data.id as number;
    await admin.agent
      .patch(`/api/adoption-requests/${id2}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });
    const approved = await admin.agent
      .patch(`/api/adoption-requests/${id2}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'APPROVED' });
    expect(approved.status).toBe(200);

    expect((await dbRequest(id1))?.status).toBe('REJECTED');
    expect((await dbRequest(id2))?.status).toBe('APPROVED');
    expect((await historyRows(id1)).some((h) => h.reason === 'OTHER_APPROVED')).toBe(false);
  });
});
describe('D06/D07 concurrencia real y rollback', () => {
  it('dos aprobaciones simultáneas: una 200 y otra 409 con estados e historiales correlacionados', async () => {
    const adminA = await loginSeed(app, 'admin@proteccion.test');
    const adminB = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const user2 = await loginSeed(app, 'user2@proteccion.test');
    const animalRes = await createAnimal(adminA, { name: 'Race Approve' });
    const animalId = animalRes.body.data.id as number;

    const r1 = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    const r2 = await user2.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user2.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    const id1 = r1.body.data.id as number;
    const id2 = r2.body.data.id as number;
    const inReview1 = await adminA.agent
      .patch(`/api/adoption-requests/${id1}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, adminA.xsrf)
      .send({ status: 'IN_REVIEW' });
    const inReview2 = await adminA.agent
      .patch(`/api/adoption-requests/${id2}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, adminA.xsrf)
      .send({ status: 'IN_REVIEW' });
    expect(inReview1.status).toBe(200);
    expect(inReview2.status).toBe(200);

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      if (holderPid === undefined) throw new Error('sin pid');

      const p1 = adminA.agent
        .patch(`/api/adoption-requests/${id1}/status`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminA.xsrf)
        .send({ status: 'APPROVED' });
      const p2 = adminB.agent
        .patch(`/api/adoption-requests/${id2}/status`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminB.xsrf)
        .send({ status: 'APPROVED' });
      const responses = Promise.all([p1, p2]);

      await waitForBlockedConnections(holderPid);
      await holder.query('COMMIT');
      const [res1, res2] = await responses;

      expect([res1.status, res2.status].sort()).toEqual([200, 409]);
      const conflict = res1.status === 409 ? res1 : res2;
      expect(conflict.body.error.code).toBe('CONFLICT');
      const final1 = await dbRequest(id1);
      const final2 = await dbRequest(id2);
      const approved =
        final1?.status === 'APPROVED' ? { row: final1, id: id1 } : { row: final2, id: id2 };
      const closed = approved.id === id1 ? { row: final2, id: id2 } : { row: final1, id: id1 };
      expect(approved.row?.status).toBe('APPROVED');
      expect(closed.row?.status).toBe('CLOSED');
      const successfulResponse = res1.status === 200 ? res1 : res2;
      expect(successfulResponse.body.data).toMatchObject({ id: approved.id, status: 'APPROVED' });
      expect((await dbAnimal(animalId))?.status).toBe('ADOPTED');
      expect(await historyRows(approved.id)).toEqual([
        {
          request_id: approved.id,
          actor_id: approved.id === id1 ? user.id : user2.id,
          previous_status: null,
          new_status: 'PENDING',
          reason: 'CREATED',
        },
        {
          request_id: approved.id,
          actor_id: adminA.id,
          previous_status: 'PENDING',
          new_status: 'IN_REVIEW',
          reason: 'TRANSITION',
        },
        {
          request_id: approved.id,
          actor_id: adminA.id,
          previous_status: 'IN_REVIEW',
          new_status: 'APPROVED',
          reason: 'TRANSITION',
        },
      ]);
      expect(await historyRows(closed.id)).toEqual([
        {
          request_id: closed.id,
          actor_id: closed.id === id1 ? user.id : user2.id,
          previous_status: null,
          new_status: 'PENDING',
          reason: 'CREATED',
        },
        {
          request_id: closed.id,
          actor_id: adminA.id,
          previous_status: 'PENDING',
          new_status: 'IN_REVIEW',
          reason: 'TRANSITION',
        },
        {
          request_id: closed.id,
          actor_id: adminA.id,
          previous_status: 'IN_REVIEW',
          new_status: 'CLOSED',
          reason: 'OTHER_APPROVED',
        },
      ]);
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // The transaction may already have committed.
      }
      await holder.end();
    }
  });

  it('alta vs aprobación: resultados HTTP y cierre dependen del ganador del lock', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const user2 = await loginSeed(app, 'user2@proteccion.test');
    const animalRes = await createAnimal(admin, { name: 'Race Create Approve' });
    const animalId = animalRes.body.data.id as number;
    const initialRequest = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    expect(initialRequest.status).toBe(201);
    const initialId = initialRequest.body.data.id as number;
    const inReview = await admin.agent
      .patch(`/api/adoption-requests/${initialId}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });
    expect(inReview.status).toBe(200);

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      if (holderPid === undefined) throw new Error('sin pid');

      const pApprove = admin.agent
        .patch(`/api/adoption-requests/${initialId}/status`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .send({ status: 'APPROVED' });
      const pCreate = user2.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user2.xsrf)
        .send({ animal_id: animalId, captchaToken: 't' });
      const responses = Promise.all([pApprove, pCreate]);

      await waitForBlockedConnections(holderPid);
      await holder.query('COMMIT');
      const [approveRes, createRes] = await responses;

      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data).toMatchObject({ id: initialId, status: 'APPROVED' });
      const animal = await dbAnimal(animalId);
      expect(animal?.status).toBe('ADOPTED');
      if (createRes.status === 201) {
        const createdId = createRes.body.data.id as number;
        expect(createRes.body.data).toMatchObject({ id: createdId, status: 'PENDING' });
        expect(await dbRequest(createdId)).toMatchObject({
          animal_id: animalId,
          user_id: user2.id,
          status: 'CLOSED',
        });
        expect(await historyRows(createdId)).toEqual([
          {
            request_id: createdId,
            actor_id: user2.id,
            previous_status: null,
            new_status: 'PENDING',
            reason: 'CREATED',
          },
          {
            request_id: createdId,
            actor_id: admin.id,
            previous_status: 'PENDING',
            new_status: 'CLOSED',
            reason: 'OTHER_APPROVED',
          },
        ]);
      } else {
        expect(createRes.status).toBe(409);
        expect(createRes.body.error.code).toBe('CONFLICT');
        expect(
          (
            await ctx.db.query<{ count: number }>(
              'SELECT COUNT(*)::int AS count FROM adoption_requests WHERE animal_id = $1 AND user_id = $2',
              [animalId, user2.id],
            )
          ).rows[0]?.count,
        ).toBe(0);
      }
      expect(await historyRows(initialId)).toEqual([
        {
          request_id: initialId,
          actor_id: user.id,
          previous_status: null,
          new_status: 'PENDING',
          reason: 'CREATED',
        },
        {
          request_id: initialId,
          actor_id: admin.id,
          previous_status: 'PENDING',
          new_status: 'IN_REVIEW',
          reason: 'TRANSITION',
        },
        {
          request_id: initialId,
          actor_id: admin.id,
          previous_status: 'IN_REVIEW',
          new_status: 'APPROVED',
          reason: 'TRANSITION',
        },
      ]);
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // The transaction may already have committed.
      }
      await holder.end();
    }
  });

  it('cambio de estado vs aprobación: resultados HTTP, estado e historial según el orden', async () => {
    const adminA = await loginSeed(app, 'admin@proteccion.test');
    const adminB = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const animalRes = await createAnimal(adminA, { name: 'Race Status Approve' });
    const animalId = animalRes.body.data.id as number;
    const created = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    expect(created.status).toBe(201);
    const requestId = created.body.data.id as number;
    const inReview = await adminA.agent
      .patch(`/api/adoption-requests/${requestId}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, adminA.xsrf)
      .send({ status: 'IN_REVIEW' });
    expect(inReview.status).toBe(200);

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      if (holderPid === undefined) throw new Error('sin pid');

      const pReject = adminA.agent
        .patch(`/api/adoption-requests/${requestId}/status`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminA.xsrf)
        .send({ status: 'REJECTED' });
      const pApprove = adminB.agent
        .patch(`/api/adoption-requests/${requestId}/status`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, adminB.xsrf)
        .send({ status: 'APPROVED' });
      const responses = Promise.all([pReject, pApprove]);

      await waitForBlockedConnections(holderPid);
      await holder.query('COMMIT');
      const [rejectRes, approveRes] = await responses;
      const finalRequest = await dbRequest(requestId);
      const finalAnimal = await dbAnimal(animalId);

      if (rejectRes.status === 200) {
        expect(rejectRes.body.data).toMatchObject({ id: requestId, status: 'REJECTED' });
        expect(approveRes.status).toBe(409);
        expect(approveRes.body.error.code).toBe('CONFLICT');
        expect(finalRequest?.status).toBe('REJECTED');
        expect(finalAnimal?.status).toBe('AVAILABLE');
        expect(await historyRows(requestId)).toEqual([
          {
            request_id: requestId,
            actor_id: user.id,
            previous_status: null,
            new_status: 'PENDING',
            reason: 'CREATED',
          },
          {
            request_id: requestId,
            actor_id: adminA.id,
            previous_status: 'PENDING',
            new_status: 'IN_REVIEW',
            reason: 'TRANSITION',
          },
          {
            request_id: requestId,
            actor_id: adminA.id,
            previous_status: 'IN_REVIEW',
            new_status: 'REJECTED',
            reason: 'TRANSITION',
          },
        ]);
      } else {
        expect(rejectRes.status).toBe(409);
        expect(rejectRes.body.error.code).toBe('CONFLICT');
        expect(approveRes.status).toBe(200);
        expect(approveRes.body.data).toMatchObject({ id: requestId, status: 'APPROVED' });
        expect(finalRequest?.status).toBe('APPROVED');
        expect(finalAnimal?.status).toBe('ADOPTED');
        expect(await historyRows(requestId)).toEqual([
          {
            request_id: requestId,
            actor_id: user.id,
            previous_status: null,
            new_status: 'PENDING',
            reason: 'CREATED',
          },
          {
            request_id: requestId,
            actor_id: adminA.id,
            previous_status: 'PENDING',
            new_status: 'IN_REVIEW',
            reason: 'TRANSITION',
          },
          {
            request_id: requestId,
            actor_id: adminB.id,
            previous_status: 'IN_REVIEW',
            new_status: 'APPROVED',
            reason: 'TRANSITION',
          },
        ]);
      }
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // The transaction may already have committed.
      }
      await holder.end();
    }
  });

  it('alta vs archivo: códigos HTTP e historial coinciden con el ganador del lock', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const animalRes = await createAnimal(admin, { name: 'Race Create Archive' });
    const animalId = animalRes.body.data.id as number;

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      if (holderPid === undefined) throw new Error('sin pid');

      const pArchive = admin.agent
        .delete(`/api/animals/${animalId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf);
      const pCreate = user.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user.xsrf)
        .send({ animal_id: animalId, captchaToken: 't' });
      const responses = Promise.all([pArchive, pCreate]);

      await waitForBlockedConnections(holderPid);
      await holder.query('COMMIT');
      const [archiveRes, createRes] = await responses;

      expect(archiveRes.status).toBe(204);
      const animal = await dbAnimal(animalId);
      expect(animal?.archived_at).not.toBeNull();
      if (createRes.status === 201) {
        const createdId = createRes.body.data.id as number;
        expect(createRes.body.data).toMatchObject({ animal_id: animalId, status: 'PENDING' });
        expect(await dbRequest(createdId)).toMatchObject({ status: 'CLOSED', user_id: user.id });
        expect(await historyRows(createdId)).toEqual([
          {
            request_id: createdId,
            actor_id: user.id,
            previous_status: null,
            new_status: 'PENDING',
            reason: 'CREATED',
          },
          {
            request_id: createdId,
            actor_id: admin.id,
            previous_status: 'PENDING',
            new_status: 'CLOSED',
            reason: 'ANIMAL_ARCHIVED',
          },
        ]);
      } else {
        expect(createRes.status).toBe(404);
        expect(createRes.body.error.code).toBe('NOT_FOUND');
        expect(
          (
            await ctx.db.query<{ count: number }>(
              'SELECT COUNT(*)::int AS count FROM adoption_requests WHERE animal_id = $1',
              [animalId],
            )
          ).rows[0]?.count,
        ).toBe(0);
      }
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // The transaction may already have committed.
      }
      await holder.end();
    }
  });

  it('D06 duplicado mismo USER: 201 y 409 exactos, una solicitud activa e historial único', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const animalRes = await createAnimal(admin, { name: 'Race Duplicate' });
    const animalId = animalRes.body.data.id as number;

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      if (holderPid === undefined) throw new Error('sin pid');

      const p1 = user.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user.xsrf)
        .send({ animal_id: animalId, captchaToken: 't' });
      const p2 = user.agent
        .post('/api/adoption-requests')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, user.xsrf)
        .send({ animal_id: animalId, captchaToken: 't' });
      const responses = Promise.all([p1, p2]);

      await waitForBlockedConnections(holderPid);
      await holder.query('COMMIT');
      const [resA, resB] = await responses;

      expect([resA.status, resB.status].sort()).toEqual([201, 409]);
      const conflict = resA.status === 409 ? resA : resB;
      const created = resA.status === 201 ? resA : resB;
      expect(conflict.body.error.code).toBe('CONFLICT');
      const createdId = created.body.data.id as number;
      expect(created.body.data).toMatchObject({
        animal_id: animalId,
        user_id: user.id,
        status: 'PENDING',
      });
      expect(await dbRequest(createdId)).toMatchObject({ status: 'PENDING', user_id: user.id });
      const active = (
        await ctx.db.query<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM adoption_requests WHERE animal_id=$1 AND user_id=$2 AND status IN ('PENDING','IN_REVIEW')`,
          [animalId, user.id],
        )
      ).rows[0]?.n;
      expect(active).toBe(1);
      expect(await historyRows(createdId)).toEqual([
        {
          request_id: createdId,
          actor_id: user.id,
          previous_status: null,
          new_status: 'PENDING',
          reason: 'CREATED',
        },
      ]);
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // The transaction may already have committed.
      }
      await holder.end();
    }
  });

  it('D07 rollback real: fallo intermedio no deja animal adoptado ni historiales parciales', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const user = await loginSeed(app, 'user@proteccion.test');
    const user2 = await loginSeed(app, 'user2@proteccion.test');
    const animalRes = await createAnimal(admin, { name: 'Rollback Approve' });
    const animalId = animalRes.body.data.id as number;
    const reqA = await user.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    const reqB = await user2.agent
      .post('/api/adoption-requests')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, user2.xsrf)
      .send({ animal_id: animalId, captchaToken: 't' });
    const id1 = reqA.body.data.id as number;
    const id2 = reqB.body.data.id as number;
    await admin.agent
      .patch(`/api/adoption-requests/${id1}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });
    await admin.agent
      .patch(`/api/adoption-requests/${id2}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ status: 'IN_REVIEW' });

    const beforeAnimal = await dbAnimal(animalId);
    const beforeReqs = (
      await ctx.db.query<{ id: number; status: string }>(
        'SELECT id,status FROM adoption_requests WHERE animal_id=$1 ORDER BY id',
        [animalId],
      )
    ).rows;
    const beforeHist = (
      await ctx.db.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM adoption_request_history WHERE request_id = ANY($1::int[])',
        [[id1, id2]],
      )
    ).rows[0]?.n;

    const failingApp = createFailingApp(8);
    const failingAdmin = await loginSeed(failingApp, 'admin@proteccion.test');
    const failed = await failingAdmin.agent
      .patch(`/api/adoption-requests/${id1}/status`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, failingAdmin.xsrf)
      .send({ status: 'APPROVED' });
    expect(failed.status).toBe(500);

    expect((await dbAnimal(animalId))?.status).toBe(beforeAnimal?.status);
    const afterReqs = (
      await ctx.db.query<{ id: number; status: string }>(
        'SELECT id,status FROM adoption_requests WHERE animal_id=$1 ORDER BY id',
        [animalId],
      )
    ).rows;
    expect(afterReqs).toEqual(beforeReqs);
    const afterHist = (
      await ctx.db.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM adoption_request_history WHERE request_id = ANY($1::int[])',
        [[id1, id2]],
      )
    ).rows[0]?.n;
    expect(afterHist).toBe(beforeHist);
  });
});
