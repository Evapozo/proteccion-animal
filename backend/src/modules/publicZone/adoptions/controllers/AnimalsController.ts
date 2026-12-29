import type { Request, Response } from 'express';
import type { ApiListBody, ApiSuccessBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { parseStrict } from '../../../_shared_/models/validation.js';
import type { AnimalDTO } from '../models/AnimalDTO.js';
import {
  animalDetailQuerySchema,
  animalIdSchema,
  createAnimalSchema,
  emptyBodySchema,
  listAnimalsQuerySchema,
  patchAnimalSchema,
} from '../models/animalsSchemas.js';
import type { AnimalsService } from '../services/AnimalsService.js';

function requireActorId(req: Request): number {
  const actorId = req.auth?.user.id;
  if (actorId === undefined) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
  }
  return actorId;
}

export class AnimalsController {
  constructor(private readonly service: AnimalsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = parseStrict(listAnimalsQuerySchema, req.query);
    const body: ApiListBody<AnimalDTO> = await this.service.list(query, req.auth?.user.role);
    res.status(200).json(body);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const id = parseStrict(animalIdSchema, req.params.id);
    const query = parseStrict(animalDetailQuerySchema, req.query);
    const animal = await this.service.getById(id, query, req.auth?.user.role);
    const body: ApiSuccessBody<AnimalDTO> = { data: animal };
    res.status(200).json(body);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = parseStrict(createAnimalSchema, req.body);
    const animal = await this.service.create(input, requireActorId(req));
    const body: ApiSuccessBody<AnimalDTO> = { data: animal };
    res.status(201).json(body);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const id = parseStrict(animalIdSchema, req.params.id);
    const input = parseStrict(patchAnimalSchema, req.body);
    const animal = await this.service.update(id, input, requireActorId(req));
    const body: ApiSuccessBody<AnimalDTO> = { data: animal };
    res.status(200).json(body);
  };

  archive = async (req: Request, res: Response): Promise<void> => {
    const id = parseStrict(animalIdSchema, req.params.id);
    parseStrict(emptyBodySchema, req.body ?? {});
    await this.service.archive(id, requireActorId(req));
    res.status(204).end();
  };
}
