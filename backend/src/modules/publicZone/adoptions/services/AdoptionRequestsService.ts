import type { PoolClient } from 'pg';
import type { IDBService } from '../../../_shared_/db/IDBService.js';
import type { ApiListBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError, RateLimitError } from '../../../_shared_/models/errors.js';
import { DEFAULT_LIMIT, DEFAULT_OFFSET } from '../../../_shared_/models/validation.js';
import type { RateLimiter } from '../../../_shared_/services/RateLimiter.js';
import type { UserRole } from '../../auth/models/AuthDTO.js';
import type { UsersRepository } from '../../auth/repositories/UsersRepository.js';
import type { CaptchaService } from '../../auth/services/CaptchaService.js';
import {
  toAdoptionRequestDTO,
  toAdoptionRequestHistoryDTO,
  type AdoptionRequestDTO,
  type AdoptionRequestHistoryDTO,
} from '../models/AdoptionRequestDTO.js';
import type {
  CreateAdoptionRequestInput,
  HistoryQuery,
  ListAdoptionRequestsQuery,
  PatchAdoptionRequestStatusInput,
} from '../models/adoptionRequestSchemas.js';
import type { AnimalsRepository } from '../repositories/AnimalsRepository.js';
import type { AdoptionRequestsRepository } from '../repositories/AdoptionRequestsRepository.js';

type AuthContext = { readonly ip: string; readonly userAgent?: string };

export class AdoptionRequestsService {
  constructor(
    private readonly requests: AdoptionRequestsRepository,
    private readonly animals: AnimalsRepository,
    private readonly users: UsersRepository,
    private readonly captcha: CaptchaService,
    private readonly limiter: RateLimiter,
    private readonly createAccountMax: number,
    private readonly db: IDBService,
  ) {}

  private async revalidateUser(actorId: number, client: PoolClient): Promise<void> {
    const actor = await this.users.findById(actorId, client);
    if (actor === null || !actor.active) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
    }
    if (actor.role !== 'USER') {
      throw new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación');
    }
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

  async create(
    input: CreateAdoptionRequestInput,
    actorId: number,
    context: AuthContext,
  ): Promise<AdoptionRequestDTO> {
    const limit = this.limiter.consume(`adoption-create-account:${actorId}`, this.createAccountMax);
    if (!limit.allowed) throw new RateLimitError(limit.retryAfterSeconds);

    await this.captcha.verify({
      token: input.captchaToken,
      action: 'adoption_request',
      ...(context.userAgent === undefined ? {} : { userAgent: context.userAgent }),
      ...(context.ip ? { userIpAddress: context.ip } : {}),
    });

    return this.db.withTransaction(async (client) => {
      const animal = await this.animals.lockById(input.animal_id, client);
      if (animal === null || animal.archived_at !== null) {
        throw new AppError(404, 'NOT_FOUND', 'Animal no encontrado');
      }
      await this.revalidateUser(actorId, client);
      // Relock/recheck: animal already locked; state is authoritative after lock.
      if (animal.status !== 'AVAILABLE') {
        throw new AppError(409, 'CONFLICT', 'El animal no está disponible para adopción');
      }

      const created = await this.requests.createPending(input.animal_id, actorId, client);
      await this.requests.insertHistory(
        {
          requestId: created.id,
          actorId,
          previousStatus: null,
          newStatus: 'PENDING',
          reason: 'CREATED',
        },
        client,
      );
      return toAdoptionRequestDTO(created, false);
    });
  }

  async list(
    query: ListAdoptionRequestsQuery,
    actor: { readonly id: number; readonly role: UserRole },
  ): Promise<ApiListBody<AdoptionRequestDTO>> {
    if (actor.role === 'VOLUNTEER') {
      throw new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación');
    }
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? DEFAULT_OFFSET;
    const isAdmin = actor.role === 'ADMIN';
    const { rows, total } = await this.requests.list({
      limit,
      offset,
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(isAdmin ? {} : { userId: actor.id }),
    });
    return {
      data: rows.map((row) => toAdoptionRequestDTO(row, isAdmin)),
      pagination: { limit, offset, total },
    };
  }

  async updateStatus(
    requestId: number,
    input: PatchAdoptionRequestStatusInput,
    actorId: number,
  ): Promise<AdoptionRequestDTO> {
    return this.db.withTransaction(async (client) => {
      // Determinar animal_id (inmutable) antes de bloquear animal; luego bloquear animal primero.
      const targetRef = await this.requests.findById(requestId, client);
      if (targetRef === null) {
        throw new AppError(404, 'NOT_FOUND', 'Solicitud no encontrada');
      }

      const animal = await this.animals.lockById(targetRef.animal_id, client);
      if (animal === null) {
        throw new AppError(404, 'NOT_FOUND', 'Animal no encontrado');
      }
      await this.revalidateAdmin(actorId, client);

      // Releer estado/archivo tras bloqueo y bloquear solicitud objetivo.
      const lockedTarget = await this.requests.lockById(requestId, client);
      if (lockedTarget === null) {
        throw new AppError(404, 'NOT_FOUND', 'Solicitud no encontrada');
      }
      if (lockedTarget.animal_id !== targetRef.animal_id) {
        throw new AppError(409, 'CONFLICT', 'La solicitud cambió de estado');
      }

      const previous = lockedTarget.status;
      const next = input.status;
      const allowed =
        (previous === 'PENDING' && next === 'IN_REVIEW') ||
        (previous === 'IN_REVIEW' && (next === 'APPROVED' || next === 'REJECTED'));
      if (!allowed) {
        throw new AppError(409, 'CONFLICT', 'Transición de estado no válida');
      }

      if (next === 'APPROVED') {
        if (animal.status !== 'AVAILABLE' || animal.archived_at !== null) {
          throw new AppError(409, 'CONFLICT', 'El animal no está disponible para adopción');
        }
        const open = await this.requests.lockOpenByAnimal(animal.id, client);
        const current = open.find((row) => row.id === lockedTarget.id);
        if (current === undefined || current.status !== 'IN_REVIEW') {
          throw new AppError(409, 'CONFLICT', 'La solicitud ya no está en revisión');
        }

        await this.requests.updateStatus(lockedTarget.id, 'APPROVED', input.admin_notes, client);
        await this.requests.insertHistory(
          {
            requestId: lockedTarget.id,
            actorId,
            previousStatus: 'IN_REVIEW',
            newStatus: 'APPROVED',
            reason: 'TRANSITION',
          },
          client,
        );
        await this.requests.markAnimalAdopted(animal.id, client);

        for (const other of open) {
          if (other.id === lockedTarget.id) continue;
          await this.requests.closeRequest(other.id, client);
          await this.requests.insertHistory(
            {
              requestId: other.id,
              actorId,
              previousStatus: other.status,
              newStatus: 'CLOSED',
              reason: 'OTHER_APPROVED',
            },
            client,
          );
        }
      } else {
        await this.requests.updateStatus(lockedTarget.id, next, input.admin_notes, client);
        await this.requests.insertHistory(
          {
            requestId: lockedTarget.id,
            actorId,
            previousStatus: previous as 'PENDING' | 'IN_REVIEW',
            newStatus: next,
            reason: 'TRANSITION',
          },
          client,
        );
      }

      const updated = await this.requests.findById(requestId, client);
      if (updated === null) throw new Error('Solicitud actualizada no encontrada');
      return toAdoptionRequestDTO(updated, true);
    });
  }

  async listHistory(
    requestId: number,
    query: HistoryQuery,
    actor: { readonly id: number; readonly role: UserRole },
  ): Promise<ApiListBody<AdoptionRequestHistoryDTO>> {
    if (actor.role === 'VOLUNTEER') {
      throw new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación');
    }
    const request = await this.requests.findById(requestId);
    if (request === null) {
      throw new AppError(404, 'NOT_FOUND', 'Solicitud no encontrada');
    }
    const isAdmin = actor.role === 'ADMIN';
    if (!isAdmin && request.user_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND', 'Solicitud no encontrada');
    }
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? DEFAULT_OFFSET;
    const { rows, total } = await this.requests.listHistory(requestId, limit, offset);
    return {
      data: rows.map((row) => toAdoptionRequestHistoryDTO(row, isAdmin)),
      pagination: { limit, offset, total },
    };
  }
}
