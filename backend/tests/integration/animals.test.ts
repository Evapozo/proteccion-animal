import { readFileSync } from 'node:fs';
import type { Express } from 'express';
import type { IDBService } from '../../src/modules/_shared_/db/IDBService.js';
import { Client, type PoolClient, type QueryResultRow } from 'pg';
import request, { type Agent, type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app_init/config_pipeline_express/configPipeline.js';
import { PostgresDBService } from '../../src/modules/_shared_/db/PostgresDBService.js';
import { XSRF_COOKIE, XSRF_HEADER } from '../../src/modules/_shared_/http/sessionCookies.js';
import type { CaptchaService } from '../../src/modules/publicZone/auth/services/CaptchaService.js';
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig();
const ORIGIN = config.auth.appOrigin;
const ANIMAL_KEYS = [
  'id',
  'name',
  'species',
  'breed',
  'age',
  'sex',
  'status',
  'description',
  'image_url',
  'created_at',
  'updated_at',
].sort();

const captchaStub: CaptchaService = {
  async verify() {},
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
  const rotated = cookieValue(res, XSRF_COOKIE);
  if (rotated === undefined) throw new Error('Falta XSRF rotado');
  return { agent, xsrf: rotated, id: res.body.data.id };
}

async function loginSeed(targetApp: Express, email: string): Promise<LoggedUser> {
  const password = SEED_PASSWORDS.get(email);
  if (password === undefined) throw new Error('Password de fixture ausente');
  return loginAs(targetApp, email, password);
}

const VALID_ANIMAL = {
  name: '  Canela  ',
  species: '  Cat  ',
  breed: '  European Shorthair  ',
  age: 3,
  sex: 'Female',
  description: '  Gata cariñosa  ',
  image_url: 'https://proteccion.test/imagenes/canela.jpg',
};

async function createAnimal(admin: LoggedUser, overrides: object | string = {}): Promise<Response> {
  const body = typeof overrides === 'string' ? overrides : { ...VALID_ANIMAL, ...overrides };
  return admin.agent
    .post('/api/animals')
    .set('Origin', ORIGIN)
    .set(XSRF_HEADER, admin.xsrf)
    .send(body);
}

async function insertRequestWithHistory(
  animalId: number,
  userId: number,
  status: 'PENDING' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED' | 'CLOSED',
  previousStatus: 'PENDING' | 'IN_REVIEW' | null = null,
): Promise<number> {
  const req = await ctx.db.query<{ id: number }>(
    'INSERT INTO adoption_requests (animal_id, user_id, status) VALUES ($1, $2, $3) RETURNING id',
    [animalId, userId, status],
  );
  const requestId = req.rows[0]?.id;
  if (requestId === undefined) throw new Error('Solicitud sin id');
  if (previousStatus === null) {
    if (status !== 'PENDING')
      throw new Error('Estado inicial distinto de PENDING requiere historial');
    await ctx.db.query(
      `INSERT INTO adoption_request_history
         (request_id, actor_id, previous_status, new_status, reason)
       VALUES ($1, $2, NULL, 'PENDING', 'CREATED')`,
      [requestId, userId],
    );
    return requestId;
  }
  await ctx.db.query(
    `INSERT INTO adoption_request_history
       (request_id, actor_id, previous_status, new_status, reason)
     VALUES ($1, $2, NULL, $3, 'MIGRATED')`,
    [requestId, userId, previousStatus],
  );
  if (status !== 'CLOSED') {
    if (!(
      (previousStatus === 'PENDING' && status === 'IN_REVIEW') ||
      (previousStatus === 'IN_REVIEW' && (status === 'APPROVED' || status === 'REJECTED'))
    )) {
      throw new Error('Transición de historial no permitida por el esquema');
    }
    await ctx.db.query(
      `INSERT INTO adoption_request_history
         (request_id, actor_id, previous_status, new_status, reason)
       VALUES ($1, $2, $3, $4, 'TRANSITION')`,
      [requestId, userId, previousStatus, status],
    );
  }
  return requestId;
}

async function historyFor(
  requestId: number,
): Promise<
  { actor_id: number | null; previous_status: string | null; new_status: string; reason: string }[]
> {
  const res = await ctx.db.query<{
    actor_id: number | null;
    previous_status: string | null;
    new_status: string;
    reason: string;
  }>(
    `SELECT actor_id, previous_status, new_status, reason
     FROM adoption_request_history WHERE request_id = $1 ORDER BY id ASC`,
    [requestId],
  );
  return res.rows;
}

/** Envuelve el cliente real de una transacción para inyectar un fallo en la consulta N. */
function failOnQuery(client: PoolClient, failAt: number): PoolClient {
  let executed = 0;
  const wrapped = Object.create(client) as PoolClient;
  wrapped.query = ((text: string, params?: unknown[]) => {
    executed += 1;
    if (executed === failAt) {
      throw new Error('Fallo inyectado en mitad de la transacción');
    }
    return client.query(text, params);
  }) as PoolClient['query'];
  return wrapped;
}

function createFailingApp(failAt: number): Express {
  const failingDb: IDBService = {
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
  // Restaurar anyades de ejecuciones fallidas previas antes de capturar el snapshot del seed.
  await ctx.db.query(
    `DELETE FROM adoption_request_history
     WHERE request_id IN (SELECT id FROM adoption_requests WHERE animal_id > 4)`,
  );
  await ctx.db.query('DELETE FROM adoption_requests WHERE animal_id > 4');
  await ctx.db.query('DELETE FROM animals WHERE id > 4');
  animalSnapshot = (
    await ctx.db.query<AnimalSnapshot>(
      `SELECT id, name, species, breed, age, sex, status, description, image_url,
              created_at, updated_at, archived_at FROM animals ORDER BY id ASC`,
    )
  ).rows;
  requestSnapshot = (
    await ctx.db.query<RequestSnapshot>(
      `SELECT id, animal_id, user_id, status, admin_notes, created_at, updated_at
       FROM adoption_requests ORDER BY id ASC`,
    )
  ).rows;
  historySnapshot = (
    await ctx.db.query<HistorySnapshot>('SELECT id FROM adoption_request_history ORDER BY id ASC')
  ).rows;
  expect(animalSnapshot.length).toBe(4);
  expect(requestSnapshot.length).toBe(2);
  expect(historySnapshot.length).toBe(3);
});

beforeEach(() => {
  appDb = new PostgresDBService({ ...getTestDbConfig(), max: 4 });
  app = createApp(appDb, { config, captchaService: captchaStub });
});

afterEach(async () => {
  await appDb.close();
  const historyIds = historySnapshot.map((row) => row.id);
  const requestIds = requestSnapshot.map((row) => row.id);
  const animalIds = animalSnapshot.map((row) => row.id);
  await ctx.db.query('DELETE FROM adoption_request_history WHERE id <> ALL($1::int[])', [
    historyIds,
  ]);
  await ctx.db.query('DELETE FROM adoption_requests WHERE id <> ALL($1::int[])', [requestIds]);
  await ctx.db.query('DELETE FROM animals WHERE id <> ALL($1::int[])', [animalIds]);

  for (const row of animalSnapshot) {
    await ctx.db.query(
      `UPDATE animals
       SET name = $2, species = $3, breed = $4, age = $5, sex = $6, status = $7,
           description = $8, image_url = $9, created_at = $10, updated_at = $11, archived_at = $12
       WHERE id = $1`,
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
      `UPDATE adoption_requests
       SET status = $2, admin_notes = $3, created_at = $4, updated_at = $5
       WHERE id = $1`,
      [row.id, row.status, row.admin_notes, row.created_at, row.updated_at],
    );
  }
});

afterAll(async () => {
  await ctx.close();
});

describe('D01 catálogo y detalle', () => {
  it('público: default AVAILABLE, filtros species/status, paginación, orden y DTO sin archived_at', async () => {
    const base = await request(app).get('/api/animals');
    expect(base.status).toBe(200);
    expect(base.headers['cache-control']).toBe('no-store');
    expect(base.body.pagination).toEqual({ limit: 20, offset: 0, total: 4 });
    expect(base.body.data).toHaveLength(4);
    expect(base.body.data.map((animal: { id: number }) => animal.id)).toEqual(
      animalSnapshot.map((animal) => animal.id),
    );
    for (const animal of base.body.data) {
      expect(Object.keys(animal).sort()).toEqual(ANIMAL_KEYS);
      expect(animal.status).toBe('AVAILABLE');
      expect(animal).not.toHaveProperty('archived_at');
    }

    const cats = await request(app).get('/api/animals?species=cat');
    expect(cats.status).toBe(200);
    expect(cats.body.data.map((animal: { species: string }) => animal.species)).toEqual([
      'Cat',
      'Cat',
    ]);
    expect(cats.body.pagination).toEqual({ limit: 20, offset: 0, total: 2 });
    expect((await request(app).get('/api/animals?species=CAT')).body.data).toHaveLength(2);

    const dogs = await request(app).get('/api/animals?status=AVAILABLE&species=Dog');
    expect(dogs.status).toBe(200);
    expect(dogs.body.data).toHaveLength(2);
    expect(dogs.body.pagination.total).toBe(2);

    const admin = await loginSeed(app, 'admin@proteccion.test');
    const adopted = await createAnimal(admin, { name: 'Adoptado Prueba' });
    expect(adopted.status).toBe(201);
    await ctx.db.query("UPDATE animals SET status = 'ADOPTED' WHERE id = $1", [
      adopted.body.data.id,
    ]);
    const adoptedList = await request(app).get('/api/animals?status=ADOPTED');
    expect(adoptedList.status).toBe(200);
    expect(adoptedList.body.data.map((animal: { id: number }) => animal.id)).toEqual([
      adopted.body.data.id,
    ]);
    expect((await request(app).get('/api/animals')).body.pagination.total).toBe(4);

    const page = await request(app).get('/api/animals?limit=2&offset=1');
    expect(page.status).toBe(200);
    expect(page.body.data.map((animal: { id: number }) => animal.id)).toEqual([
      animalSnapshot[1]?.id,
      animalSnapshot[2]?.id,
    ]);
    expect(page.body.pagination).toEqual({ limit: 2, offset: 1, total: 4 });

    const empty = await request(app).get('/api/animals?offset=10000');
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);
    expect(empty.body.pagination).toEqual({ limit: 20, offset: 10000, total: 4 });

    const invalidQueries = [
      'limit=0',
      'limit=101',
      'offset=-1',
      'offset=10001',
      'limit=abc',
      'limit=1.5',
      'limit=',
      'status=UNKNOWN',
      'species=',
      'extra=1',
      'limit=1&limit=2',
      'includeArchived=TRUE',
    ];
    for (const query of invalidQueries) {
      const res = await request(app).get(`/api/animals?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body.error.code, query).toBe('VALIDATION_ERROR');
    }
    expect((await request(app).get('/api/animals?includeArchived=false')).status).toBe(200);
  });

  it('detalle público y restricción de includeArchived=true a ADMIN', async () => {
    const detail = await request(app).get('/api/animals/1');
    expect(detail.status).toBe(200);
    expect(detail.headers['cache-control']).toBe('no-store');
    expect(Object.keys(detail.body.data).sort()).toEqual(ANIMAL_KEYS);
    expect(detail.body.data).toMatchObject({ id: 1, name: 'Luna', status: 'AVAILABLE' });

    expect((await request(app).get('/api/animals/2147483647')).status).toBe(404);
    for (const badId of ['0', '-1', 'abc', '2147483648', '1.5']) {
      const res = await request(app).get(`/api/animals/${badId}`);
      expect(res.status, badId).toBe(400);
      expect(res.body.error.code, badId).toBe('VALIDATION_ERROR');
    }

    const anonymousForbidden = await request(app).get('/api/animals?includeArchived=true');
    expect(anonymousForbidden.status).toBe(403);
    expect(anonymousForbidden.body.error.code).toBe('FORBIDDEN');
    expect((await request(app).get('/api/animals/1?includeArchived=true')).status).toBe(403);

    for (const email of ['user@proteccion.test', 'volunteer@proteccion.test']) {
      const logged = await loginSeed(app, email);
      const list = await logged.agent.get('/api/animals?includeArchived=true');
      expect(list.status).toBe(403);
      expect(list.body.error.code).toBe('FORBIDDEN');
      expect((await logged.agent.get('/api/animals/1?includeArchived=true')).status).toBe(403);
    }

    const admin = await loginSeed(app, 'admin@proteccion.test');
    expect((await admin.agent.get('/api/animals?includeArchived=true')).status).toBe(200);
    expect((await admin.agent.get('/api/animals/1?includeArchived=true')).status).toBe(200);
    expect(
      Object.keys((await admin.agent.get('/api/animals/1?includeArchived=true')).body.data),
    ).toContain('archived_at');
  });
});

describe('D01 CRUD ADMIN y validación estricta', () => {
  it('anónimo 401, USER/VOLUNTEER 403, CSRF y origen exigidos en mutaciones', async () => {
    const anonymousAgent = request.agent(app);
    const preXsrf = await getCsrf(anonymousAgent);
    const anonymousPost = await anonymousAgent
      .post('/api/animals')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf)
      .send(VALID_ANIMAL);
    expect(anonymousPost.status).toBe(401);
    expect(anonymousPost.body.error.code).toBe('UNAUTHENTICATED');

    const anonymousPatch = await anonymousAgent
      .patch('/api/animals/1')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf)
      .send({ name: 'Otro' });
    expect(anonymousPatch.status).toBe(401);

    const anonymousDelete = await anonymousAgent
      .delete('/api/animals/1')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, preXsrf);
    expect(anonymousDelete.status).toBe(401);

    expect((await request(app).post('/api/animals').send(VALID_ANIMAL)).status).toBe(403);
    expect((await request(app).patch('/api/animals/1').send({ name: 'Otro' })).status).toBe(403);
    expect((await request(app).delete('/api/animals/1')).status).toBe(403);

    for (const email of ['user@proteccion.test', 'volunteer@proteccion.test']) {
      const logged = await loginSeed(app, email);
      expect(
        (
          await logged.agent
            .post('/api/animals')
            .set('Origin', ORIGIN)
            .set(XSRF_HEADER, logged.xsrf)
            .send(VALID_ANIMAL)
        ).status,
      ).toBe(403);
      expect(
        (
          await logged.agent
            .patch('/api/animals/1')
            .set('Origin', ORIGIN)
            .set(XSRF_HEADER, logged.xsrf)
            .send({ name: 'Otro' })
        ).status,
      ).toBe(403);
      expect(
        (
          await logged.agent
            .delete('/api/animals/1')
            .set('Origin', ORIGIN)
            .set(XSRF_HEADER, logged.xsrf)
        ).status,
      ).toBe(403);
    }

    const admin = await loginSeed(app, 'admin@proteccion.test');
    const noCsrf = await admin.agent.post('/api/animals').set('Origin', ORIGIN).send(VALID_ANIMAL);
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    const badOrigin = await admin.agent
      .post('/api/animals')
      .set('Origin', 'https://externo.test')
      .set(XSRF_HEADER, admin.xsrf)
      .send(VALID_ANIMAL);
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('CSRF_INVALID');
  });

  it('POST crea AVAILABLE con validación estricta y sin campos prohibidos', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const created = await createAnimal(admin);
    expect(created.status).toBe(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(Object.keys(created.body.data).sort()).toEqual([...ANIMAL_KEYS, 'archived_at'].sort());
    expect(created.body.data).toMatchObject({
      name: 'Canela',
      species: 'Cat',
      breed: 'European Shorthair',
      age: 3,
      sex: 'Female',
      status: 'AVAILABLE',
      description: 'Gata cariñosa',
      image_url: 'https://proteccion.test/imagenes/canela.jpg',
      archived_at: null,
    });

    const minimal = await createAnimal(admin, {
      name: 'Sin Extras',
      species: 'Dog',
      breed: 'Mixed',
      age: 0,
      sex: 'Male',
      description: null,
      image_url: null,
    });
    expect(minimal.status).toBe(201);
    expect(minimal.body.data).toMatchObject({
      status: 'AVAILABLE',
      description: null,
      image_url: null,
      archived_at: null,
    });

    const longDescription = 'a'.repeat(4001);
    const longUrl = `https://proteccion.test/${'a'.repeat(500)}`;
    const emptyResponse = await admin.agent
      .post('/api/animals')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({});
    expect(emptyResponse.status).toBe(400);
    expect(emptyResponse.body.error.code).toBe('VALIDATION_ERROR');

    const invalidBodies: (object | string)[] = [
      { name: '' },
      { name: ' '.repeat(101) },
      { ...VALID_ANIMAL, species: '' },
      { ...VALID_ANIMAL, species: 's'.repeat(51) },
      { ...VALID_ANIMAL, breed: '' },
      { ...VALID_ANIMAL, breed: 'b'.repeat(101) },
      { ...VALID_ANIMAL, age: -1 },
      { ...VALID_ANIMAL, age: 1.5 },
      { ...VALID_ANIMAL, age: '3' },
      { ...VALID_ANIMAL, age: 2147483648 },
      { ...VALID_ANIMAL, sex: '' },
      { ...VALID_ANIMAL, sex: 'x'.repeat(11) },
      { ...VALID_ANIMAL, description: '' },
      { ...VALID_ANIMAL, description: longDescription },
      { ...VALID_ANIMAL, description: 42 },
      { ...VALID_ANIMAL, image_url: 'http://proteccion.test/foto.jpg' },
      { ...VALID_ANIMAL, image_url: 'no-es-url' },
      { ...VALID_ANIMAL, image_url: 'https://proteccion.test/foto\u0000.jpg' },
      { ...VALID_ANIMAL, image_url: longUrl },
      { ...VALID_ANIMAL, status: 'ADOPTED' },
      { ...VALID_ANIMAL, status: 'AVAILABLE' },
      { ...VALID_ANIMAL, id: 999 },
      { ...VALID_ANIMAL, archived_at: null },
      { ...VALID_ANIMAL, created_at: '2026-01-01T00:00:00Z' },
      { ...VALID_ANIMAL, updated_at: '2026-01-01T00:00:00Z' },
      { ...VALID_ANIMAL, extra: true },
      '{"name":"a","name":"b"}',
      '{json-invalido',
    ];
    for (const body of invalidBodies) {
      const res = await createAnimal(admin, body);
      expect(`${res.status} ${res.body.error?.code ?? ''} <= ${JSON.stringify(body)}`).toMatch(
        /^400 VALIDATION_ERROR <= /,
      );
    }

    for (const duplicateBody of [
      '{"name":"a","name":"b"}',
      '{"description": null, "description": null}',
      '{"name":"a","extra":1,"extra":2}',
    ]) {
      const duplicated = await admin.agent
        .post('/api/animals')
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .set('Content-Type', 'application/json')
        .send(duplicateBody);
      expect(duplicated.status, duplicateBody).toBe(400);
      expect(duplicated.body.error.code, duplicateBody).toBe('VALIDATION_ERROR');
    }

    const finalCount = await ctx.db.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM animals',
    );
    expect(finalCount.rows[0]?.total).toBe(6);
  });

  it('PATCH edita campos permitidos, permite null explícito y rechaza status/id/fechas/archivado', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const created = await createAnimal(admin);
    expect(created.status).toBe(201);
    const id: number = created.body.data.id;
    const before = await ctx.db.query<{ updated_at: Date }>(
      'SELECT updated_at FROM animals WHERE id = $1',
      [id],
    );

    const patch = (body: object | string) =>
      admin.agent
        .patch(`/api/animals/${id}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .set('Content-Type', 'application/json')
        .send(body);

    const partial = await patch({ name: '  Canela Nueva  ', age: 4 });
    expect(partial.status).toBe(200);
    expect(partial.headers['cache-control']).toBe('no-store');
    expect(Object.keys(partial.body.data).sort()).toEqual([...ANIMAL_KEYS, 'archived_at'].sort());
    expect(partial.body.data).toMatchObject({
      id,
      name: 'Canela Nueva',
      age: 4,
      species: 'Cat',
      status: 'AVAILABLE',
      archived_at: null,
    });
    expect(new Date(partial.body.data.updated_at).getTime()).toBeGreaterThanOrEqual(
      before.rows[0]?.updated_at.getTime() ?? 0,
    );

    const clearNulls = await patch({ description: null, image_url: null });
    expect(clearNulls.status).toBe(200);
    expect(clearNulls.body.data).toMatchObject({ description: null, image_url: null });
    const stored = await ctx.db.query<{ description: string | null; image_url: string | null }>(
      'SELECT description, image_url FROM animals WHERE id = $1',
      [id],
    );
    expect(stored.rows[0]).toEqual({ description: null, image_url: null });

    const invalidBodies: (object | string)[] = [
      {},
      { status: 'ADOPTED' },
      { status: 'AVAILABLE' },
      { id: 999 },
      { archived_at: null },
      { created_at: '2026-01-01T00:00:00Z' },
      { updated_at: '2026-01-01T00:00:00Z' },
      { age: -1 },
      { age: 1.2 },
      { name: '' },
      { image_url: 'http://proteccion.test/x.jpg' },
      { extra: 1 },
      '{"name":"a","name":"b"}',
    ];
    for (const body of invalidBodies) {
      const res = await patch(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code, JSON.stringify(body)).toBe('VALIDATION_ERROR');
    }

    for (const badId of ['0', '-1', 'abc', '2147483648']) {
      const res = await admin.agent
        .patch(`/api/animals/${badId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf)
        .send({ name: 'Otro' });
      expect(res.status, badId).toBe(400);
    }
    const missing = await admin.agent
      .patch('/api/animals/2147483647')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ name: 'Otro' });
    expect(missing.status).toBe(404);

    const del = await admin.agent
      .delete(`/api/animals/${id}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(del.status).toBe(204);
    expect(del.text).toBe('');

    const patchArchived = await patch({ name: 'Intento' });
    expect(patchArchived.status).toBe(409);
    expect(patchArchived.body.error.code).toBe('CONFLICT');
  });
});

describe('archivo lógico, historial, privacidad e idempotencia', () => {
  it('cierra solo abiertas, registra ANIMAL_ARCHIVED con actor real, conserva terminales y repite 204', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const created = await createAnimal(admin, { name: 'Archivo Prueba' });
    const animalId: number = created.body.data.id;
    const userRows = await ctx.db.query<{ id: number }>(
      "SELECT id FROM users WHERE email IN ('user@proteccion.test', 'user2@proteccion.test') ORDER BY id",
    );
    const userA = userRows.rows[0]?.id;
    const userB = userRows.rows[1]?.id;
    if (userA === undefined || userB === undefined) throw new Error('Fixtures de users ausentes');

    const pending = await insertRequestWithHistory(animalId, userA, 'PENDING');
    const inReview = await insertRequestWithHistory(animalId, userB, 'IN_REVIEW', 'PENDING');
    const rejected = await insertRequestWithHistory(animalId, userA, 'REJECTED', 'IN_REVIEW');
    const approved = await insertRequestWithHistory(animalId, userB, 'APPROVED', 'IN_REVIEW');
    const closed = await insertRequestWithHistory(animalId, userA, 'CLOSED', 'PENDING');
    const historyBefore = (
      await ctx.db.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM adoption_request_history',
      )
    ).rows[0]?.total;

    const del = await admin.agent
      .delete(`/api/animals/${animalId}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(del.status).toBe(204);
    expect(del.text).toBe('');
    expect(del.headers['cache-control']).toBe('no-store');

    const animalRow = await ctx.db.query<{ status: string; archived_at: Date | null }>(
      'SELECT status, archived_at FROM animals WHERE id = $1',
      [animalId],
    );
    expect(animalRow.rows[0]?.status).toBe('AVAILABLE');
    expect(animalRow.rows[0]?.archived_at).toBeInstanceOf(Date);

    const requests = await ctx.db.query<{ id: number; status: string }>(
      'SELECT id, status FROM adoption_requests WHERE animal_id = $1 ORDER BY id ASC',
      [animalId],
    );
    expect(requests.rows).toEqual([
      { id: pending, status: 'CLOSED' },
      { id: inReview, status: 'CLOSED' },
      { id: rejected, status: 'REJECTED' },
      { id: approved, status: 'APPROVED' },
      { id: closed, status: 'CLOSED' },
    ]);

    expect(await historyFor(pending)).toEqual([
      expect.objectContaining({ actor_id: userA, new_status: 'PENDING', reason: 'CREATED' }),
      expect.objectContaining({
        actor_id: admin.id,
        previous_status: 'PENDING',
        new_status: 'CLOSED',
        reason: 'ANIMAL_ARCHIVED',
      }),
    ]);
    expect(await historyFor(inReview)).toEqual([
      expect.objectContaining({ actor_id: userB, new_status: 'PENDING', reason: 'MIGRATED' }),
      expect.objectContaining({
        actor_id: userB,
        previous_status: 'PENDING',
        new_status: 'IN_REVIEW',
        reason: 'TRANSITION',
      }),
      expect.objectContaining({
        actor_id: admin.id,
        previous_status: 'IN_REVIEW',
        new_status: 'CLOSED',
        reason: 'ANIMAL_ARCHIVED',
      }),
    ]);
    expect((await historyFor(rejected)).length).toBe(2);
    expect((await historyFor(approved)).length).toBe(2);
    expect((await historyFor(closed)).length).toBe(1);
    expect(
      (
        await ctx.db.query<{ total: number }>(
          "SELECT COUNT(*)::int AS total FROM adoption_request_history WHERE reason = 'ANIMAL_ARCHIVED'",
        )
      ).rows[0]?.total,
    ).toBe(2);

    // Privacidad: archivado invisible salvo ADMIN con includeArchived=true.
    for (const agent of [
      undefined,
      (await loginSeed(app, 'user@proteccion.test')).agent,
      (await loginSeed(app, 'volunteer@proteccion.test')).agent,
    ]) {
      const target = agent ?? request(app);
      const list = await target.get('/api/animals');
      expect(list.body.data.map((animal: { id: number }) => animal.id)).not.toContain(animalId);
      expect(list.body.pagination.total).toBe(4);
      const detail = await target.get(`/api/animals/${animalId}`);
      expect(detail.status).toBe(404);
    }
    expect((await admin.agent.get(`/api/animals/${animalId}`)).status).toBe(404);
    const adminList = await admin.agent.get('/api/animals?includeArchived=true');
    expect(adminList.status).toBe(200);
    expect(adminList.body.pagination.total).toBe(5);
    const adminDetail = await admin.agent.get(`/api/animals/${animalId}?includeArchived=true`);
    expect(adminDetail.status).toBe(200);
    expect(typeof adminDetail.body.data.archived_at).toBe('string');
    expect(Object.keys(adminDetail.body.data).sort()).toEqual(
      [...ANIMAL_KEYS, 'archived_at'].sort(),
    );

    const repeated = await admin.agent
      .delete(`/api/animals/${animalId}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(repeated.status).toBe(204);
    expect(repeated.text).toBe('');
    expect(
      (
        await ctx.db.query<{ total: number }>(
          'SELECT COUNT(*)::int AS total FROM adoption_request_history',
        )
      ).rows[0]?.total,
    ).toBe((historyBefore ?? 0) + 2);

    expect(
      (
        await admin.agent
          .delete('/api/animals/2147483647')
          .set('Origin', ORIGIN)
          .set(XSRF_HEADER, admin.xsrf)
      ).status,
    ).toBe(404);
    const badDelete = await admin.agent
      .delete('/api/animals/abc')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(badDelete.status).toBe(400);
    const bodyOnDelete = await admin.agent
      .delete('/api/animals/1')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf)
      .send({ extra: true });
    expect(bodyOnDelete.status).toBe(400);
  });

  it('archiva animal del seed conservando historial previo y cerrando sus dos solicitudes abiertas', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const seedRequests = (
      await ctx.db.query<{ id: number; status: string }>(
        'SELECT id, status FROM adoption_requests ORDER BY id ASC',
      )
    ).rows;
    expect(seedRequests).toHaveLength(2);

    const del = await admin.agent
      .delete('/api/animals/1')
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(del.status).toBe(204);

    const after = (
      await ctx.db.query<{ id: number; status: string }>(
        'SELECT id, status FROM adoption_requests ORDER BY id ASC',
      )
    ).rows;
    expect(after.map((r) => r.status)).toEqual(['CLOSED', 'CLOSED']);
    for (const row of after) {
      expect(await historyFor(row.id)).toEqual([
        expect.objectContaining({ reason: 'CREATED' }),
        ...(row.id === seedRequests[0]?.id
          ? [expect.objectContaining({ reason: 'TRANSITION' })]
          : []),
        expect.objectContaining({
          actor_id: admin.id,
          previous_status: seedRequests.find((s) => s.id === row.id)?.status,
          new_status: 'CLOSED',
          reason: 'ANIMAL_ARCHIVED',
        }),
      ]);
    }
  });

  it('bloquea la fila animal antes de archivar: solapamiento real con otra transacción', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const created = await createAnimal(admin, { name: 'Bloqueo Fila' });
    const animalId: number = created.body.data.id;
    const userId = (
      await ctx.db.query<{ id: number }>(
        "SELECT id FROM users WHERE email = 'user@proteccion.test'",
      )
    ).rows[0]?.id;
    if (userId === undefined) throw new Error('Fixture de usuario ausente');
    const requestId = await insertRequestWithHistory(animalId, userId, 'PENDING');

    const holder = new Client({ connectionString: getTestDbConfig().connectionString });
    await holder.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM animals WHERE id = $1 FOR UPDATE', [animalId]);
      const holderPid = (await holder.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]?.pid;
      expect(holderPid).toBeTypeOf('number');

      const delPromise = admin.agent
        .delete(`/api/animals/${animalId}`)
        .set('Origin', ORIGIN)
        .set(XSRF_HEADER, admin.xsrf);

      const deadline = Date.now() + 8000;
      let overlapObserved = false;
      let delResolvedEarly = false;
      void delPromise.then(() => {
        delResolvedEarly = true;
      });
      while (Date.now() < deadline && !overlapObserved && !delResolvedEarly) {
        const waiters = await ctx.db.query<{ pid: number; blockers: number[] }>(
          `SELECT l.pid, pg_blocking_pids(l.pid) AS blockers
           FROM pg_locks l
           WHERE l.granted = false
             AND l.mode = 'ShareLock'
             AND l.locktype = 'transactionid'
             AND l.pid <> $1
             AND $1 = ANY(pg_blocking_pids(l.pid))`,
          [holderPid],
        );
        const waiter = waiters.rows[0];
        if (
          waiter !== undefined &&
          holderPid !== undefined &&
          waiter.blockers.includes(holderPid)
        ) {
          overlapObserved = true;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(
        overlapObserved,
        'DELETE debe esperar al bloqueo de fila del animal bloqueado por holder',
      ).toBe(true);

      await holder.query('COMMIT');
      const del = await delPromise;
      expect(del.status).toBe(204);
    } finally {
      try {
        await holder.query('ROLLBACK');
      } catch {
        // Transacción ya finalizada.
      }
      await holder.end();
    }

    expect(
      (
        await ctx.db.query<{ status: string }>(
          'SELECT status FROM adoption_requests WHERE id = $1',
          [requestId],
        )
      ).rows[0]?.status,
    ).toBe('CLOSED');
    expect(
      (await historyFor(requestId)).filter((h) => h.reason === 'ANIMAL_ARCHIVED'),
    ).toHaveLength(1);
  });

  it('D07 rollback real ante fallo intermedio: sin cambios parciales y archivo posterior correcto', async () => {
    const admin = await loginSeed(app, 'admin@proteccion.test');
    const created = await createAnimal(admin, { name: 'Rollback Archivo' });
    const animalId: number = created.body.data.id;
    const userRows = await ctx.db.query<{ id: number }>(
      "SELECT id FROM users WHERE email IN ('user@proteccion.test', 'user2@proteccion.test') ORDER BY id",
    );
    const userA = userRows.rows[0]?.id;
    const userB = userRows.rows[1]?.id;
    if (userA === undefined || userB === undefined) throw new Error('Fixtures ausentes');
    const first = await insertRequestWithHistory(animalId, userA, 'PENDING');
    const second = await insertRequestWithHistory(animalId, userB, 'IN_REVIEW', 'PENDING');
    const historyBefore = (
      await ctx.db.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM adoption_request_history',
      )
    ).rows[0]?.total;

    // Consulta 7 = cierre de la segunda solicitud: tras archivar, cerrar la primera y escribir historial.
    const failingApp = createFailingApp(7);
    const failingAdmin = await loginSeed(failingApp, 'admin@proteccion.test');
    const failed = await failingAdmin.agent
      .delete(`/api/animals/${animalId}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, failingAdmin.xsrf);
    expect(failed.status).toBe(500);
    expect(failed.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(failed.body)).not.toContain('SELECT');
    expect(JSON.stringify(failed.body)).not.toContain('INSERT');

    const animalAfterRollback = await ctx.db.query<{ archived_at: Date | null }>(
      'SELECT archived_at FROM animals WHERE id = $1',
      [animalId],
    );
    expect(animalAfterRollback.rows[0]?.archived_at).toBeNull();
    expect(
      (
        await ctx.db.query<{ id: number; status: string }>(
          'SELECT id, status FROM adoption_requests WHERE animal_id = $1 ORDER BY id ASC',
          [animalId],
        )
      ).rows,
    ).toEqual([
      { id: first, status: 'PENDING' },
      { id: second, status: 'IN_REVIEW' },
    ]);
    expect(
      (
        await ctx.db.query<{ total: number }>(
          'SELECT COUNT(*)::int AS total FROM adoption_request_history',
        )
      ).rows[0]?.total,
    ).toBe(historyBefore);

    const retry = await admin.agent
      .delete(`/api/animals/${animalId}`)
      .set('Origin', ORIGIN)
      .set(XSRF_HEADER, admin.xsrf);
    expect(retry.status).toBe(204);
    expect(
      (
        await ctx.db.query<{ archived_at: Date | null }>(
          'SELECT archived_at FROM animals WHERE id = $1',
          [animalId],
        )
      ).rows[0]?.archived_at,
    ).toBeInstanceOf(Date);
    expect(
      (
        await ctx.db.query<{ total: number }>(
          "SELECT COUNT(*)::int AS total FROM adoption_request_history WHERE reason = 'ANIMAL_ARCHIVED'",
        )
      ).rows[0]?.total,
    ).toBe(2);
  });
});
