import type { QueryResult, QueryResultRow } from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app_init/config_pipeline_express/configPipeline.js';
import { CsrfService } from '../../src/modules/_shared_/controllers/CsrfService.js';
import {
  PRE_SESSION_COOKIE,
  XSRF_COOKIE,
  XSRF_HEADER,
} from '../../src/modules/_shared_/controllers/sessionCookies.js';
import type { IDBService } from '../../src/modules/_shared_/controllers/DbServices/IDBService.js';
import { makeTestConfig } from '../helpers/testConfig.js';

const config = makeTestConfig();

function fakeDb(rows: QueryResultRow[] = [], error?: Error): IDBService {
  return {
    query: <T extends QueryResultRow>(): Promise<QueryResult<T>> => {
      if (error !== undefined) return Promise.reject(error);
      return Promise.resolve({
        command: 'SELECT',
        rowCount: rows.length,
        oid: 0,
        rows: rows as T[],
        fields: [],
      });
    },
    withTransaction: async <T>(): Promise<T> => {
      throw new Error('withTransaction no utilizado en pruebas unitarias de createApp');
    },
    close: async () => {},
  };
}

describe('createApp (unitario, sin PostgreSQL)', () => {
  it('responde 200 en /api/health con envelope data y sin exponer x-powered-by', async () => {
    const app = createApp(fakeDb([{ n: 1 }]), { config });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('responde 503 genérico sin stack ni mensaje interno cuando la DB falla', async () => {
    const app = createApp(fakeDb([], new Error('SECRETO_INTERNO_CONTRASENA_SQL')), { config });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Base de datos no disponible' },
    });
    expect(JSON.stringify(res.body)).not.toContain('SECRETO_INTERNO');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('responde 404 NOT_FOUND para rutas inexistentes', async () => {
    const app = createApp(fakeDb(), { config });
    const res = await request(app).get('/api/inexistente');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rechaza JSON malformado y bodies mayores que 32 KiB con 400 VALIDATION_ERROR', async () => {
    const app = createApp(fakeDb(), { config });
    const malformed = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{inválido');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const tooLarge = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send({ payload: 'x'.repeat(40000) });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('VALIDATION_ERROR');

    const csrf = new CsrfService(config.auth);
    const pre = csrf.createPreSession();
    const xsrf = csrf.signXsrf(pre.nonce);
    const duplicate = await request(app)
      .post('/api/auth/register')
      .set('Origin', config.auth.appOrigin)
      .set('Cookie', `${PRE_SESSION_COOKIE}=${pre.token}; ${XSRF_COOKIE}=${xsrf}`)
      .set(XSRF_HEADER, xsrf)
      .set('Content-Type', 'application/json')
      .send('{"email":"a@b.test","email":"c@d.test"}');
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error.code).toBe('VALIDATION_ERROR');
  });
});
