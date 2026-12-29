import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../../publicZone/auth/models/AuthDTO.js';
import { AppError } from '../models/errors.js';

/** Autorización por rol sobre la identidad ya verificada contra la base de datos. */
export function requireRole(...roles: readonly UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.auth === undefined) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida'));
      return;
    }
    if (!roles.includes(req.auth.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Sin permisos para esta operación'));
      return;
    }
    next();
  };
}
