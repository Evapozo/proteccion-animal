import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresDBService } from '../../src/modules/_shared_/controllers/DbServices/PostgresDBService.js';
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await createTestDb();
});

afterAll(async () => {
  await ctx.close();
});

describe('PostgresDBService con PostgreSQL real aislado', () => {
  it('ejecuta consultas parametrizadas fuera de transacción', async () => {
    const res = await ctx.db.query<{ value: number }>('SELECT $1::int AS value', [7]);
    expect(res.rows[0]?.value).toBe(7);
  });

  it('confirma (COMMIT) usando un único cliente y libera la conexión', async () => {
    const pid = await ctx.db.withTransaction(async (client) => {
      const first = await client.query<{ pid: number; value: number }>(
        'SELECT pg_backend_pid() AS pid, 42::int AS value',
      );
      const second = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      expect(second.rows[0]?.pid).toBe(first.rows[0]?.pid);
      return first.rows[0]?.pid;
    });
    expect(typeof pid).toBe('number');
    const after = await ctx.db.query<{ value: number }>('SELECT 2::int AS value');
    expect(after.rows[0]?.value).toBe(2);
  });

  it('revierte (ROLLBACK) ante error lanzado y reutiliza el cliente sin estado previo', async () => {
    await expect(
      ctx.db.withTransaction(async (client) => {
        await client.query('CREATE TEMP TABLE pa_rollback_probe (x int)');
        throw new Error('abortar transacción');
      }),
    ).rejects.toThrow('abortar transacción');

    const probe = await ctx.db.withTransaction(async (client) => {
      const res = await client.query<{ regclass: string | null }>(
        "SELECT to_regclass('pg_temp.pa_rollback_probe')::text AS regclass",
      );
      return res.rows[0]?.regclass ?? null;
    });
    expect(probe).toBeNull();
  });

  it('revierte ante error SQL y deja el cliente utilizable', async () => {
    await expect(
      ctx.db.withTransaction(async (client) => {
        await client.query('SELECT 1/0');
      }),
    ).rejects.toThrow();

    const res = await ctx.db.withTransaction(async (client) => {
      const r = await client.query<{ value: number }>('SELECT 9::int AS value');
      return r.rows[0]?.value;
    });
    expect(res).toBe(9);
  });

  it('cierra el pool de forma ordenada y rechaza consultas posteriores', async () => {
    const db = new PostgresDBService(getTestDbConfig());
    await db.close();
    await expect(db.query('SELECT 1')).rejects.toThrow();
  });
});
