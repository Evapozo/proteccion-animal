import type { IDBService } from '../../../_shared_/db/IDBService.js';
import type { ApiListBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { toUserDTO, type UserDTO } from '../models/AuthDTO.js';
import type { ListUsersQuery, PatchUserInput } from '../models/usersSchemas.js';
import type { UsersRepository } from '../repositories/UsersRepository.js';

/** Clave fija global de bloqueo advisory transaccional para cambios de role/active. */
export const ADMIN_USERS_LOCK_KEY = 6185492301;

const DEFAULT_LIMIT = 20;
const DEFAULT_OFFSET = 0;

export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly db: IDBService,
  ) {}

  async list(query: ListUsersQuery): Promise<ApiListBody<UserDTO>> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const offset = query.offset ?? DEFAULT_OFFSET;
    const { rows, total } = await this.users.list(limit, offset);
    return {
      data: rows.map(toUserDTO),
      pagination: { limit, offset, total },
    };
  }

  /** Serializa la mutación, revalida al actor y garantiza >=1 ADMIN activo en la misma transacción. */
  async patch(actorId: number, targetId: number, patch: PatchUserInput): Promise<UserDTO> {
    return this.db.withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_USERS_LOCK_KEY]);

      const actor = await this.users.findById(actorId, client);
      if (actor === null || !actor.active) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
      }
      if (actor.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación');
      }

      const updated = await this.users.updateRoleAndActive(targetId, patch, client);
      if (updated === null) {
        throw new AppError(404, 'NOT_FOUND', 'Usuario no encontrado');
      }

      const activeAdmins = await this.users.countActiveAdmins(client);
      if (activeAdmins < 1) {
        throw new AppError(409, 'CONFLICT', 'Debe quedar al menos un ADMIN activo');
      }

      return toUserDTO(updated);
    });
  }
}
