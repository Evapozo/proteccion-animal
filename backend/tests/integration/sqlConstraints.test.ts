import { Client, DatabaseError, type PoolClient } from 'pg';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, getTestDbConfig, type TestDbContext } from '../helpers/testDb.js';

let ctx: TestDbContext;

beforeAll(async () => {
  ctx = await createTestDb();
});

afterAll(async () => {
  await ctx.close();
});

const ROLLBACK_SENTINEL = 'sonda revertida';

async function sqlStateOf(
  fn: (client: PoolClient) => Promise<unknown>,
): Promise<string | undefined> {
  try {
    await ctx.db.withTransaction(async (client) => {
      await fn(client);
      // Toda sonda se ejecuta dentro de una transacción revertida: nunca persiste cambios.
      throw new Error(ROLLBACK_SENTINEL);
    });
    return undefined;
  } catch (error) {
    if (error instanceof Error && error.message === ROLLBACK_SENTINEL) {
      return undefined;
    }
    // Solo SQLSTATE de PostgreSQL: cualquier otro fallo (red, cliente, lógica)
    // se propaga para no enmascararlo como restricción cumplida o sonda exitosa.
    if (error instanceof DatabaseError) {
      return error.code;
    }
    throw error;
  }
}

const CHECK = '23514';
const FK = '23503';
const RESTRICT = '23001';
const UNIQUE = '23505';
const TRIGGER = 'P0001';

describe('Esquema V2 S01/S03 sobre PostgreSQL aislado', () => {
  it('mantiene las seis tablas y los recuentos de fixtures sin modificar datos', async () => {
    expect(ctx.databaseName).toMatch(/_test$/);
    const res = await ctx.db.query<{ t: string; n: number }>(`
      SELECT 'users' AS t, count(*)::int AS n FROM users
      UNION ALL SELECT 'animals', count(*)::int FROM animals
      UNION ALL SELECT 'adoption_requests', count(*)::int FROM adoption_requests
      UNION ALL SELECT 'map_reports', count(*)::int FROM map_reports
      UNION ALL SELECT 'colony_notes', count(*)::int FROM colony_notes
      UNION ALL SELECT 'adoption_request_history', count(*)::int FROM adoption_request_history
      ORDER BY t
    `);
    expect(Object.fromEntries(res.rows.map((r) => [r.t, r.n]))).toEqual({
      adoption_request_history: 3,
      adoption_requests: 2,
      animals: 4,
      colony_notes: 1,
      map_reports: 3,
      users: 4,
    });
  });

  it('los hashes de los fixtures tienen formato bcrypt coste 12 (sin exponerlos)', async () => {
    const res = await ctx.db.query<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(res.rows).toHaveLength(4);
    for (const row of res.rows) {
      expect(row.password_hash).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
    }
  });

  it('rechaza FK huérfana y ON DELETE RESTRICT', async () => {
    expect(
      await sqlStateOf((c) =>
        c.query(
          'INSERT INTO adoption_requests (animal_id, user_id) VALUES (999999, (SELECT id FROM users LIMIT 1))',
        ),
      ),
    ).toBe(FK);
    expect(
      await sqlStateOf((c) => c.query("DELETE FROM users WHERE email = 'user@proteccion.test'")),
    ).toBe(RESTRICT);
  });

  it('rechaza email sin normalizar o vacío', async () => {
    for (const email of ['Mayus@proteccion.test', '']) {
      expect(
        await sqlStateOf((c) =>
          c.query(
            "INSERT INTO users (name, email, password_hash, role) VALUES ('X', $1, 'hash', 'USER')",
            [email],
          ),
        ),
      ).toBe(CHECK);
    }
  });

  it('rechaza latitud/longitud fuera de rango y COLONY sin protección', async () => {
    const base =
      'INSERT INTO map_reports (user_id, type, title, lat, lng, is_sensitive_protected) VALUES ((SELECT id FROM users LIMIT 1)';
    expect(await sqlStateOf((c) => c.query(`${base}, 'LOST', 'X', 91, 0, FALSE)`))).toBe(CHECK);
    expect(await sqlStateOf((c) => c.query(`${base}, 'LOST', 'X', 0, 181, FALSE)`))).toBe(CHECK);
    expect(await sqlStateOf((c) => c.query(`${base}, 'COLONY', 'X', 0, 0, FALSE)`))).toBe(CHECK);
  });

  it('rechaza role, status y type inválidos', async () => {
    expect(
      await sqlStateOf((c) =>
        c.query(
          "INSERT INTO users (name, email, password_hash, role) VALUES ('X', 'x@test.com', 'h', 'GUEST')",
        ),
      ),
    ).toBe(CHECK);
    expect(
      await sqlStateOf((c) =>
        c.query(
          "INSERT INTO animals (name, species, breed, age, sex, status) VALUES ('X', 'Cat', 'Mix', 1, 'Male', 'LOST')",
        ),
      ),
    ).toBe(CHECK);
    expect(
      await sqlStateOf((c) =>
        c.query(
          "INSERT INTO map_reports (user_id, type, title, lat, lng) VALUES ((SELECT id FROM users LIMIT 1), 'OTHER', 'X', 0, 0)",
        ),
      ),
    ).toBe(CHECK);
    expect(
      await sqlStateOf((c) =>
        c.query(
          "INSERT INTO adoption_requests (animal_id, user_id, status) VALUES ((SELECT id FROM animals LIMIT 1), (SELECT id FROM users LIMIT 1), 'DONE')",
        ),
      ),
    ).toBe(CHECK);
  });

  it('aplica los índices únicos de aprobación y solicitud activa', async () => {
    expect(
      await sqlStateOf(async (c) => {
        const users = await c.query<{ id: number }>(
          'SELECT id FROM users WHERE role = $1 ORDER BY id',
          ['USER'],
        );
        const animal = (await c.query<{ id: number }>("SELECT id FROM animals WHERE name = 'Toby'"))
          .rows[0]?.id;
        for (const user of users.rows) {
          await c.query(
            "INSERT INTO adoption_requests (animal_id, user_id, status) VALUES ($1, $2, 'APPROVED')",
            [animal, user.id],
          );
        }
      }),
    ).toBe(UNIQUE);

    expect(
      await sqlStateOf((c) =>
        c.query(`
          INSERT INTO adoption_requests (animal_id, user_id, status)
          SELECT a.id, u.id, 'PENDING'
          FROM animals a, users u
          WHERE a.name = 'Luna' AND u.email = 'user@proteccion.test'
        `),
      ),
    ).toBe(UNIQUE);
  });

  it('los triggers bloquean notas fuera de colonia y el cambio de tipo de aviso', async () => {
    expect(
      await sqlStateOf((c) =>
        c.query(`
          INSERT INTO colony_notes (colony_id, author_id, note)
          SELECT r.id, u.id, 'Nota de prueba'
          FROM map_reports r, users u
          WHERE r.type = 'LOST' AND u.email = 'volunteer@proteccion.test'
        `),
      ),
    ).toBe(TRIGGER);
    expect(
      await sqlStateOf((c) =>
        c.query("UPDATE map_reports SET type = 'SIGHTING' WHERE type = 'COLONY'"),
      ),
    ).toBe(TRIGGER);
  });

  it('valida actor y transición en adoption_request_history', async () => {
    expect(
      await sqlStateOf((c) =>
        c.query(`
          INSERT INTO adoption_request_history (request_id, actor_id, previous_status, new_status, reason)
          SELECT id, NULL, 'PENDING', 'IN_REVIEW', 'TRANSITION' FROM adoption_requests LIMIT 1
        `),
      ),
    ).toBe(CHECK);
    expect(
      await sqlStateOf((c) =>
        c.query(`
          INSERT INTO adoption_request_history (request_id, actor_id, previous_status, new_status, reason)
          SELECT id, user_id, 'PENDING', 'APPROVED', 'TRANSITION' FROM adoption_requests LIMIT 1
        `),
      ),
    ).toBe(CHECK);
    expect(
      await sqlStateOf((c) =>
        c.query(`
          INSERT INTO adoption_request_history (request_id, actor_id, previous_status, new_status, reason)
          SELECT id, NULL, NULL, 'PENDING', 'MIGRATED' FROM adoption_requests LIMIT 1
        `),
      ),
    ).toBeUndefined();
  });

  it('seed.sql rechaza ejecutarse sobre una base _test no vacía sin alterar datos', async () => {
    const client = new Client({
      connectionString: getTestDbConfig().connectionString,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
    });
    await client.connect();
    try {
      await expect(client.query(readFileSync('src/db/seed.sql', 'utf8'))).rejects.toThrow(/vacía/);
    } finally {
      await client.end();
    }
    const users = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM users');
    expect(users.rows[0]?.n).toBe(4);
  });
});
