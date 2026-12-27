import { DatabaseError } from 'pg';
import type { IDBService } from '../../_shared_/controllers/DbServices/IDBService.js';
import { AppError } from '../../_shared_/models/errors.js';
import type { UserRow } from './models/AuthDTO.js';

const USER_COLUMNS =
  'id, name, email, password_hash, role, active, created_at, updated_at' as const;

export interface NewUser {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
}

export class UsersRepository {
  constructor(private readonly db: IDBService) {}

  async findById(id: number): Promise<UserRow | null> {
    const result = await this.db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [
      id,
    ]);
    return result.rows[0] ?? null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    const result = await this.db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE email = $1`,
      [email],
    );
    return result.rows[0] ?? null;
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
}
