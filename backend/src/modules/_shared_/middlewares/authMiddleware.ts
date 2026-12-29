import type { NextFunction, Request, Response } from 'express';
import type { UserDTO } from '../../publicZone/auth/models/AuthDTO.js';
import { AppError } from '../models/errors.js';
import { SESSION_COOKIE } from '../http/sessionCookies.js';

export interface AuthSession {
  readonly user: UserDTO;
  readonly jti: string;
}

export interface SessionVerifier {
  verifySession(token: string | undefined): Promise<AuthSession | null>;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthSession;
  }
}

export function createAuthMiddleware(verifier: SessionVerifier) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const cookies: Record<string, string | undefined> = req.cookies ?? {};
      const session = await verifier.verifySession(cookies[SESSION_COOKIE]);
      if (session === null) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
      }
      req.auth = session;
      next();
    } catch (error) {
      next(error);
    }
  };
}
