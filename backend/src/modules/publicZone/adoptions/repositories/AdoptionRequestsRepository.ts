import { DatabaseError } from 'pg';
import type { IDBService, QueryExecutor } from '../../../_shared_/db/IDBService.js';
import { AppError } from '../../../_shared_/models/errors.js';
import type {
  AdoptionRequestHistoryRow,
  AdoptionRequestReason,
  AdoptionRequestRow,
  AdoptionRequestStatus,
} from '../models/AdoptionRequestDTO.js';

const REQUEST_COLUMNS = `ar.id, ar.animal_id, ar.user_id, ar.status, ar.admin_notes,
  ar.created_at, ar.updated_at, u.name AS applicant_name, u.email AS applicant_email`;

export interface AdoptionRequestListFilters {
  readonly limit: number;
  readonly offset: number;
  readonly status?: AdoptionRequestStatus | undefined;
  readonly userId?: number | undefined;
}

export interface LockedRequestRow {
  readonly id: number;
  readonly animal_id: number;
  readonly user_id: number;
  readonly status: AdoptionRequestStatus;
  readonly admin_notes: string | null;
}

export interface OpenRequestRow {
  readonly id: number;
  readonly status: 'PENDING' | 'IN_REVIEW';
}

export class AdoptionRequestsRepository {
  constructor(private readonly db: IDBService) {}

  async list(
    filters: AdoptionRequestListFilters,
  ): Promise<{ readonly rows: AdoptionRequestRow[]; readonly total: number }> {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (filters.userId !== undefined) {
      params.push(filters.userId);
      conditions.push(`ar.user_id = $${params.length}`);
    }
    if (filters.status !== undefined) {
      params.push(filters.status);
      conditions.push(`ar.status = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const count = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM adoption_requests ar ${where}`,
      params,
    );
    const rows = await this.db.query<AdoptionRequestRow>(
      `SELECT ${REQUEST_COLUMNS}
       FROM adoption_requests ar
       JOIN users u ON u.id = ar.user_id
       ${where}
       ORDER BY ar.id ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, filters.offset],
    );
    return { rows: rows.rows, total: count.rows[0]?.total ?? 0 };
  }

  async findById(
    id: number,
    executor: QueryExecutor = this.db,
  ): Promise<AdoptionRequestRow | null> {
    const result = await executor.query<AdoptionRequestRow>(
      `SELECT ${REQUEST_COLUMNS}
       FROM adoption_requests ar
       JOIN users u ON u.id = ar.user_id
       WHERE ar.id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async lockById(id: number, executor: QueryExecutor): Promise<LockedRequestRow | null> {
    const result = await executor.query<LockedRequestRow>(
      `SELECT id, animal_id, user_id, status, admin_notes
       FROM adoption_requests
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async lockOpenByAnimal(animalId: number, executor: QueryExecutor): Promise<OpenRequestRow[]> {
    const result = await executor.query<OpenRequestRow>(
      `SELECT id, status
       FROM adoption_requests
       WHERE animal_id = $1 AND status IN ('PENDING', 'IN_REVIEW')
       ORDER BY id ASC
       FOR UPDATE`,
      [animalId],
    );
    return result.rows;
  }

  async createPending(
    animalId: number,
    userId: number,
    executor: QueryExecutor,
  ): Promise<AdoptionRequestRow> {
    try {
      const result = await executor.query<AdoptionRequestRow>(
        `WITH inserted AS (
           INSERT INTO adoption_requests (animal_id, user_id, status)
           VALUES ($1, $2, 'PENDING')
           RETURNING id, animal_id, user_id, status, admin_notes, created_at, updated_at
         )
         SELECT inserted.id, inserted.animal_id, inserted.user_id, inserted.status,
                inserted.admin_notes, inserted.created_at, inserted.updated_at,
                u.name AS applicant_name, u.email AS applicant_email
         FROM inserted
         JOIN users u ON u.id = inserted.user_id`,
        [animalId, userId],
      );
      const row = result.rows[0];
      if (row === undefined) throw new Error('Inserción sin fila resultante');
      return row;
    } catch (error) {
      if (error instanceof DatabaseError && error.code === '23505') {
        throw new AppError(409, 'CONFLICT', 'Ya existe una solicitud activa para este animal');
      }
      throw error;
    }
  }

  async updateStatus(
    id: number,
    status: AdoptionRequestStatus,
    adminNotes: string | null | undefined,
    executor: QueryExecutor,
  ): Promise<void> {
    const result = await executor.query(
      `UPDATE adoption_requests
       SET status = $2,
           admin_notes = CASE WHEN $3 THEN $4 ELSE admin_notes END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, status, adminNotes !== undefined, adminNotes ?? null],
    );
    if (result.rowCount !== 1) throw new Error('Actualización de solicitud sin fila resultante');
  }

  async markAnimalAdopted(animalId: number, executor: QueryExecutor): Promise<void> {
    const result = await executor.query(
      `UPDATE animals
       SET status = 'ADOPTED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [animalId],
    );
    if (result.rowCount !== 1) throw new Error('Actualización de animal sin fila resultante');
  }

  async closeRequest(id: number, executor: QueryExecutor): Promise<void> {
    await executor.query(
      `UPDATE adoption_requests
       SET status = 'CLOSED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id],
    );
  }

  async insertHistory(
    input: {
      readonly requestId: number;
      readonly actorId: number | null;
      readonly previousStatus: AdoptionRequestStatus | null;
      readonly newStatus: AdoptionRequestStatus;
      readonly reason: AdoptionRequestReason;
    },
    executor: QueryExecutor,
  ): Promise<void> {
    await executor.query(
      `INSERT INTO adoption_request_history
         (request_id, actor_id, previous_status, new_status, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [input.requestId, input.actorId, input.previousStatus, input.newStatus, input.reason],
    );
  }

  async listHistory(
    requestId: number,
    limit: number,
    offset: number,
  ): Promise<{ readonly rows: AdoptionRequestHistoryRow[]; readonly total: number }> {
    const count = await this.db.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM adoption_request_history WHERE request_id = $1',
      [requestId],
    );
    const rows = await this.db.query<AdoptionRequestHistoryRow>(
      `SELECT id, request_id, actor_id, previous_status, new_status, reason, created_at
       FROM adoption_request_history
       WHERE request_id = $1
       ORDER BY created_at ASC, id ASC
       LIMIT $2 OFFSET $3`,
      [requestId, limit, offset],
    );
    return { rows: rows.rows, total: count.rows[0]?.total ?? 0 };
  }
}
