import type { Request, Response } from 'express';
import type { ApiListBody, ApiSuccessBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { parseStrict } from '../../../_shared_/models/validation.js';
import type { UserDTO } from '../models/AuthDTO.js';
import { listUsersQuerySchema, patchUserSchema, userIdSchema } from '../models/usersSchemas.js';
import type { UsersService } from '../services/UsersService.js';

export class UsersController {
  constructor(private readonly service: UsersService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = parseStrict(listUsersQuerySchema, req.query);
    const body: ApiListBody<UserDTO> = await this.service.list(query);
    res.status(200).json(body);
  };

  patch = async (req: Request, res: Response): Promise<void> => {
    const id = parseStrict(userIdSchema, req.params.id);
    const input = parseStrict(patchUserSchema, req.body);
    const actorId = req.auth?.user.id;
    if (actorId === undefined) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
    }
    const user = await this.service.patch(actorId, id, input);
    const body: ApiSuccessBody<UserDTO> = { data: user };
    res.status(200).json(body);
  };
}
