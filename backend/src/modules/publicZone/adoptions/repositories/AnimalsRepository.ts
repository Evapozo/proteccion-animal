import type { IDBService, QueryExecutor } from '../../../_shared_/db/IDBService.js';
import type { AnimalRow, AnimalStatus } from '../models/AnimalDTO.js';
import type { CreateAnimalInput, PatchAnimalInput } from '../models/animalsSchemas.js';

const ANIMAL_COLUMNS =
  'id, name, species, breed, age, sex, status, description, image_url, created_at, updated_at, archived_at' as const;

export type OpenRequestStatus = 'PENDING' | 'IN_REVIEW';

export interface OpenRequestRow {
  readonly id: number;
  readonly status: OpenRequestStatus;
}

export interface AnimalListFilters {
  readonly limit: number;
  readonly offset: number;
  readonly status: AnimalStatus;
  readonly species?: string | undefined;
  readonly includeArchived: boolean;
}

export class AnimalsRepository {
  constructor(private readonly db: IDBService) {}

  async list(
    filters: AnimalListFilters,
  ): Promise<{ readonly rows: AnimalRow[]; readonly total: number }> {
    const params: unknown[] = [filters.status];
    const conditions = ['status = $1'];

    if (filters.species !== undefined) {
      params.push(filters.species);
      conditions.push(`LOWER(species) = LOWER($${params.length})`);
    }
    if (!filters.includeArchived) {
      conditions.push('archived_at IS NULL');
    }

    const where = conditions.join(' AND ');
    const count = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM animals WHERE ${where}`,
      params,
    );
    const rows = await this.db.query<AnimalRow>(
      `SELECT ${ANIMAL_COLUMNS} FROM animals WHERE ${where} ORDER BY id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, filters.offset],
    );
    return { rows: rows.rows, total: count.rows[0]?.total ?? 0 };
  }

  async findById(id: number, executor: QueryExecutor = this.db): Promise<AnimalRow | null> {
    const result = await executor.query<AnimalRow>(
      `SELECT ${ANIMAL_COLUMNS} FROM animals WHERE id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async lockById(id: number, executor: QueryExecutor): Promise<AnimalRow | null> {
    const result = await executor.query<AnimalRow>(
      `SELECT ${ANIMAL_COLUMNS} FROM animals WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  async create(input: CreateAnimalInput, executor: QueryExecutor = this.db): Promise<AnimalRow> {
    const result = await executor.query<AnimalRow>(
      `INSERT INTO animals (name, species, breed, age, sex, status, description, image_url)
       VALUES ($1, $2, $3, $4, $5, 'AVAILABLE', $6, $7)
       RETURNING ${ANIMAL_COLUMNS}`,
      [
        input.name,
        input.species,
        input.breed,
        input.age,
        input.sex,
        input.description ?? null,
        input.image_url ?? null,
      ],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('Inserción sin fila resultante');
    return row;
  }

  async update(id: number, patch: PatchAnimalInput, executor: QueryExecutor): Promise<AnimalRow> {
    const result = await executor.query<AnimalRow>(
      `UPDATE animals
       SET name = COALESCE($2, name),
           species = COALESCE($3, species),
           breed = COALESCE($4, breed),
           age = COALESCE($5, age),
           sex = COALESCE($6, sex),
           description = CASE WHEN $7 THEN $8 ELSE description END,
           image_url = CASE WHEN $9 THEN $10 ELSE image_url END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING ${ANIMAL_COLUMNS}`,
      [
        id,
        patch.name ?? null,
        patch.species ?? null,
        patch.breed ?? null,
        patch.age ?? null,
        patch.sex ?? null,
        patch.description !== undefined,
        patch.description ?? null,
        patch.image_url !== undefined,
        patch.image_url ?? null,
      ],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('Actualización sin fila resultante');
    return row;
  }

  async archive(id: number, executor: QueryExecutor): Promise<void> {
    const result = await executor.query(
      `UPDATE animals
       SET archived_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND archived_at IS NULL`,
      [id],
    );
    if (result.rowCount !== 1) {
      throw new Error('El archivo del animal se modificó fuera de la transacción');
    }
  }

  async lockOpenRequests(animalId: number, executor: QueryExecutor): Promise<OpenRequestRow[]> {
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

  async closeRequest(requestId: number, executor: QueryExecutor): Promise<void> {
    await executor.query(
      `UPDATE adoption_requests
       SET status = 'CLOSED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [requestId],
    );
  }

  async insertArchiveHistory(
    requestId: number,
    actorId: number,
    previousStatus: OpenRequestStatus,
    executor: QueryExecutor,
  ): Promise<void> {
    await executor.query(
      `INSERT INTO adoption_request_history
         (request_id, actor_id, previous_status, new_status, reason)
       VALUES ($1, $2, $3, 'CLOSED', 'ANIMAL_ARCHIVED')`,
      [requestId, actorId, previousStatus],
    );
  }
}
