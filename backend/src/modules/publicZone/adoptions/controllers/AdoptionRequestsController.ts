import type { Request, Response } from 'express';
import type { ApiListBody, ApiSuccessBody } from '../../../_shared_/models/ResponseAPI.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { parseStrict } from '../../../_shared_/models/validation.js';
import type {
  AdoptionRequestDTO,
  AdoptionRequestHistoryDTO,
} from '../models/AdoptionRequestDTO.js';
import {
  adoptionRequestIdSchema,
  createAdoptionRequestSchema,
  historyQuerySchema,
  listAdoptionRequestsQuerySchema,
  patchAdoptionRequestStatusSchema,
} from '../models/adoptionRequestSchemas.js';
import type { AdoptionRequestsService } from '../services/AdoptionRequestsService.js';

function requireActor(req: Request): {
  readonly id: number;
  readonly role: 'USER' | 'VOLUNTEER' | 'ADMIN';
} {
  const actor = req.auth?.user;
  if (actor === undefined) throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
  return actor;
}

export class AdoptionRequestsController {
  constructor(private readonly service: AdoptionRequestsService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = parseStrict(createAdoptionRequestSchema, req.body);
    const userAgent = req.get('user-agent')?.slice(0, 256);
    const created = await this.service.create(input, actor.id, {
      ip: req.ip ?? 'unknown',
      ...(userAgent === undefined ? {} : { userAgent }),
    });
    const body: ApiSuccessBody<AdoptionRequestDTO> = { data: created };
    res.status(201).json(body);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const query = parseStrict(listAdoptionRequestsQuerySchema, req.query);
    const body: ApiListBody<AdoptionRequestDTO> = await this.service.list(query, actor);
    res.status(200).json(body);
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const id = parseStrict(adoptionRequestIdSchema, req.params.id);
    const input = parseStrict(patchAdoptionRequestStatusSchema, req.body);
    const updated = await this.service.updateStatus(id, input, actor.id);
    const body: ApiSuccessBody<AdoptionRequestDTO> = { data: updated };
    res.status(200).json(body);
  };

  listHistory = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const id = parseStrict(adoptionRequestIdSchema, req.params.id);
    const query = parseStrict(historyQuerySchema, req.query);
    const body: ApiListBody<AdoptionRequestHistoryDTO> = await this.service.listHistory(
      id,
      query,
      actor,
    );
    res.status(200).json(body);
  };
}
