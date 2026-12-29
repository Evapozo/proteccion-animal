import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../../../app_init/config.js';
import type { JwtTokenService } from '../../publicZone/auth/services/JwtTokenService.js';
import { AppError } from '../models/errors.js';
import type { CsrfService } from '../services/CsrfService.js';
import {
  PRE_SESSION_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  XSRF_COOKIE,
  XSRF_HEADER,
} from '../http/sessionCookies.js';

/** Doble submit firmado, ligado a jti JWT o pre-sesión, con comprobación de origen. */
export function createCsrfMiddleware(
  config: AppConfig,
  csrfService: CsrfService,
  jwtTokenService: JwtTokenService,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const origin = req.get('origin');
    const fetchSite = req.get('sec-fetch-site');
    if (origin !== config.auth.appOrigin || fetchSite === 'cross-site') {
      next(new AppError(403, 'CSRF_INVALID', 'Solicitud CSRF inválida'));
      return;
    }

    const cookies: Record<string, string | undefined> = req.cookies ?? {};
    const claims = jwtTokenService.verify(cookies[SESSION_COOKIE]);
    const binding = csrfService.resolveBindingForRequest(
      claims?.jti,
      cookies[PRE_SESSION_COOKIE],
      SESSION_TTL_MS,
    );
    if (
      binding === undefined ||
      !csrfService.verifyXsrf(cookies[XSRF_COOKIE], req.get(XSRF_HEADER), binding.value)
    ) {
      next(new AppError(403, 'CSRF_INVALID', 'Solicitud CSRF inválida'));
      return;
    }
    next();
  };
}
