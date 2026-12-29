import type { PoolClient } from 'pg';
import type { IDBService } from '../../../_shared_/db/IDBService.js';
import type { ApiListBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { DEFAULT_LIMIT, DEFAULT_OFFSET } from '../../../_shared_/models/validation.js';
import type { UserRole } from '../../auth/models/AuthDTO.js';
import type { UsersRepository } from '../../auth/repositories/UsersRepository.js';
import { toAnimalDTO, type AnimalDTO } from '../models/AnimalDTO.js';
import type {
  AnimalDetailQuery,
  CreateAnimalInput,
  ListAnimalsQuery,
  PatchAnimalInput,
} from '../models/animalsSchemas.js';
import type { AnimalsRepository } from '../repositories/AnimalsRepository.js';

export class AnimalsService {
  constructor(
    private readonly animals: AnimalsRepository,
    private readonly users: UsersRepository,
    private readonly db: IDBService,
  ) {}

  private resolveArchivedVisibility(
    includeArchived: string | undefined,
    role: UserRole | undefined,
  ): boolean {
    if (includeArchived === 'true' && role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Solo ADMIN puede incluir archivados');
    }
    return role === 'ADMIN' && includeArchived === 'true';
  }

  private async revalidateAdmin(actorId: number, client: PoolClient): Promise<void> {
    const actor = await this.users.findById(actorId, client);
    if (actor === null || !actor.active) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
    }
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación');
    }
  }

  async list(query: ListAnimalsQuery, role: UserRole | undefined): Promise<ApiListBody<AnimalDTO>> {
    const includeArchived = this.resolveArchivedVisibility(query.includeArchived, role);
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? DEFAULT_OFFSET;
    const { rows, total } = await this.animals.list({
      limit,
      offset,
      status: query.status ?? 'AVAILABLE',
      ...(query.species === undefined ? {} : { species: query.species }),
      includeArchived,
    });
    return {
      data: rows.map((row) => toAnimalDTO(row, role === 'ADMIN')),
      pagination: { limit, offset, total },
    };
  }

  async getById(
    id: number,
    query: AnimalDetailQuery,
    role: UserRole | undefined,
  ): Promise<AnimalDTO> {
    const includeArchived = this.resolveArchivedVisibility(query.includeArchived, role);
    const row = await this.animals.findById(id);
    if (row === null || (row.archived_at !== null && !includeArchived)) {
      throw new AppError(404, 'NOT_FOUND', 'Animal no encontrado');
    }
    return toAnimalDTO(row, role === 'ADMIN');
  }

  async create(input: CreateAnimalInput, actorId: number): Promise<AnimalDTO> {
    return this.db.withTransaction(async (client) => {
      await this.revalidateAdmin(actorId, client);
      return toAnimalDTO(await this.animals.create(input, client), true);
    });
  }

  async update(id: number, input: PatchAnimalInput, actorId: number): Promise<AnimalDTO> {
    return this.db.withTransaction(async (client) => {
      const locked = await this.animals.lockById(id, client);
      if (locked === null) {
        throw new AppError(404, 'NOT_FOUND', 'Animal no encontrado');
      }
      await this.revalidateAdmin(actorId, client);
      if (locked.archived_at !== null) {
        throw new AppError(409, 'CONFLICT', 'No se puede editar un animal archivado');
      }
      const updated = await this.animals.update(id, input, client);
      return toAnimalDTO(updated, true);
    });
  }

  /** Archivo lógico idempotente: bloquea fila, fija archived_at, cierra abiertas y registra historial. */
  async archive(id: number, actorId: number): Promise<void> {
    await this.db.withTransaction(async (client) => {
      const locked = await this.animals.lockById(id, client);
      if (locked === null) {
        throw new AppError(404, 'NOT_FOUND', 'Animal no encontrado');
      }
      await this.revalidateAdmin(actorId, client);
      if (locked.archived_at !== null) return;

      await this.animals.archive(id, client);
      const openRequests = await this.animals.lockOpenRequests(id, client);
      for (const req of openRequests) {
        await this.animals.closeRequest(req.id, client);
        await this.animals.insertArchiveHistory(req.id, actorId, req.status, client);
      }
    });
  }
}
