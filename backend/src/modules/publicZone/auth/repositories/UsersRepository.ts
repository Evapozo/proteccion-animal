import { DatabaseError, type QueryResult, type QueryResultRow } from 'pg';
import type { IDBService } from '../../../_shared_/db/IDBService.js';
import { AppError } from '../../../_shared_/models/errors.js';
import type { UserRow, UserRole } from '../models/AuthDTO.js';

const USER_COLUMNS =
  'id, name, email, password_hash, role, active, created_at, updated_at' as const;

/** Cliente capable de ejecutar SQL parametrizado (pool o cliente de transacción). */
export interface QueryExecutor {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface NewUser {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
}

export interface UserPatch {
  readonly role?: UserRole | undefined;
  readonly active?: boolean | undefined;
}

export class UsersRepository {
  constructor(private readonly db: IDBService) {}

  async findById(id: number, executor: QueryExecutor = this.db): Promise<UserRow | null> {
    const result = await executor.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    const result = await this.db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE email = $1`,
      [email],
    );
    return result.rows[0] ?? null;
  }

  async list(
    limit: number,
    offset: number,
  ): Promise<{ readonly rows: UserRow[]; readonly total: number }> {
    const count = await this.db.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM users',
    );
    const rows = await this.db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users ORDER BY id ASC LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return { rows: rows.rows, total: count.rows[0]?.total ?? 0 };
  }

  async create(user: NewUser): Promise<UserRow> {
    try {
      const result = await this.db.query<UserRow>(
        `INSERT INTO users (name, email, password_hash, role, active)
         VALUES ($1, $2, $3, 'USER', TRUE)
         RETURNING ${USER_COLUMNS}`,
        [user.name, user.email, user.passwordHash],
      );
      const row = result.rows[0];
      if (row === undefined) throw new Error('Inserción sin fila resultante');
      return row;
    } catch (error) {
      if (error instanceof DatabaseError && error.code === '23505') {
        throw new AppError(409, 'CONFLICT', 'El email ya está registrado');
      }
      throw error;
    }
  }

  async updateRoleAndActive(
    id: number,
    patch: UserPatch,
    executor: QueryExecutor = this.db,
  ): Promise<UserRow | null> {
    const result = await executor.query<UserRow>(
      `UPDATE users
       SET role = COALESCE($2, role),
           active = COALESCE($3, active),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING ${USER_COLUMNS}`,
      [id, patch.role ?? null, patch.active ?? null],
    );
    return result.rows[0] ?? null;
  }

  async countActiveAdmins(executor: QueryExecutor = this.db): Promise<number> {
    const result = await executor.query<{ total: number }>(
      "SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND active = TRUE",
    );
    return result.rows[0]?.total ?? 0;
  }
}
