import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { IDBService } from '../../modules/_shared_/controllers/DbServices/IDBService.js';
import { AppError } from '../../modules/_shared_/models/errors.js';
import type { ApiErrorBody, ApiSuccessBody } from '../../modules/_shared_/models/ResponseAPI.js';

const JSON_BODY_LIMIT = 32 * 1024;

function isBodyParserError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error.type === 'entity.parse.failed' || error.type === 'entity.too.large')
  );
}

export function createApp(db: IDBService): Express {
    const app = express();

    app.disable('x-powered-by');
    app.use(helmet());

    app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    app.use(express.json({ limit: JSON_BODY_LIMIT, strict: true }));

  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await db.query('SELECT 1');
      const body: ApiSuccessBody<{ status: 'ok' }> = { data: { status: 'ok' } };
      res.status(200).json(body);
    } catch {
      const body: ApiErrorBody = {
        error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Base de datos no disponible' },
      };
      res.status(503).json(body);
    }
  });

  app.use((_req: Request, res: Response) => {
    const body: ApiErrorBody = { error: { code: 'NOT_FOUND', message: 'Recurso no encontrado' } };
    res.status(404).json(body);
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AppError) {
      const body: ApiErrorBody = { error: { code: error.code, message: error.message } };
      res.status(error.status).json(body);
      return;
    }
    if (isBodyParserError(error)) {
      const body: ApiErrorBody = {
        error: { code: 'VALIDATION_ERROR', message: 'Cuerpo JSON inválido o demasiado grande' },
      };
      res.status(400).json(body);
      return;
    }
    // Sin stack, SQL ni detalles del error: nunca exponer información interna.
    const body: ApiErrorBody = { error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } };
    res.status(500).json(body);
  });

  return app;
}
