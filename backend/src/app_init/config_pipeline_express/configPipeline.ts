import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { loadConfig, type AppConfig } from '../config.js';
import type { IDBService } from '../../modules/_shared_/db/IDBService.js';
import { createCsrfMiddleware } from '../../modules/_shared_/middlewares/csrfMiddleware.js';
import { AppError, RateLimitError } from '../../modules/_shared_/models/errors.js';
import type { ApiErrorBody, ApiSuccessBody } from '../../modules/_shared_/models/ResponseAPI.js';
import {
  assertUniqueJsonKeys,
  InvalidJsonBodyError,
} from '../../modules/_shared_/models/validation.js';
import type { CaptchaService } from '../../modules/publicZone/auth/services/CaptchaService.js';
import { createAuthDependencies } from '../../modules/publicZone/auth/dependencies.js';
import { createAuthRouter } from '../../modules/publicZone/auth/routes/authRoutes.js';
import { createUsersRouter } from '../../modules/publicZone/auth/routes/usersRoutes.js';
import { createAdoptionsDependencies } from '../../modules/publicZone/adoptions/dependencies.js';
import { createAnimalsRouter } from '../../modules/publicZone/adoptions/routes/animalsRoutes.js';
import { createAdoptionRequestsRouter } from '../../modules/publicZone/adoptions/routes/adoptionRequestsRoutes.js';

const JSON_BODY_LIMIT = 32 * 1024;

export interface AppOptions {
  readonly config?: AppConfig;
  readonly captchaService?: CaptchaService;
}

function isBodyParserError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error.type === 'entity.parse.failed' || error.type === 'entity.too.large')
  );
}

export function createApp(db: IDBService, options: AppOptions = {}): Express {
  const config = options.config ?? loadConfig();
  const auth = createAuthDependencies(db, config, options.captchaService);
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(cookieParser());
  app.use(
    express.json({
      limit: JSON_BODY_LIMIT,
      strict: true,
      verify: (_req, _res, buf) => {
        assertUniqueJsonKeys(buf.toString('utf8'));
      },
    }),
  );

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

  app.use('/api', createCsrfMiddleware(config, auth.csrfService, auth.jwtTokenService));
  app.use('/api/auth', createAuthRouter(auth));
  app.use('/api/users', createUsersRouter(auth));
  const adoptions = createAdoptionsDependencies(db, auth.authService, auth.captchaService, config);
  app.use('/api/animals', createAnimalsRouter(adoptions));
  app.use('/api/adoption-requests', createAdoptionRequestsRouter(adoptions));

  app.use((_req: Request, res: Response) => {
    const body: ApiErrorBody = { error: { code: 'NOT_FOUND', message: 'Recurso no encontrado' } };
    res.status(404).json(body);
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof RateLimitError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
      const body: ApiErrorBody = { error: { code: error.code, message: error.message } };
      res.status(error.status).json(body);
      return;
    }
    if (error instanceof AppError || error instanceof InvalidJsonBodyError) {
      const status = error instanceof AppError ? error.status : 400;
      const code = error instanceof AppError ? error.code : 'VALIDATION_ERROR';
      const message = error instanceof AppError ? error.message : 'Cuerpo JSON inválido';
      const body: ApiErrorBody = { error: { code, message } };
      res.status(status).json(body);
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
    const body: ApiErrorBody = {
      error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' },
    };
    res.status(500).json(body);
  });

  return app;
}
