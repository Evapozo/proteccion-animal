import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app_init/config_pipeline_express/configPipeline.js';
import { PostgresDBService } from '../../src/modules/_shared_/controllers/DbServices/PostgresDBService.js';
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await createTestDb();
});

afterAll(async () => {
  await ctx.close();
});

describe('GET /api/health con PostgreSQL real aislado', () => {
  it('devuelve 200 cuando la base _test está accesible', async () => {
    const app = createApp(ctx.db);
    const res = await request(app).get('/api/health');
    expect(ctx.databaseName).toMatch(/_test$/);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('devuelve 503 sin stack ni detalles cuando el pool está cerrado', async () => {
    const closedDb = new PostgresDBService(getTestDbConfig());
    await closedDb.close();
    const app = createApp(closedDb);
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toMatch(/pool|connect|ECONN|password/i);
  });
});
