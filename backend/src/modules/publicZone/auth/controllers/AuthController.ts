import type { Request, Response } from 'express';
import type { AppConfig } from '../../../../app_init/config.js';
import type { CsrfService } from '../../../_shared_/services/CsrfService.js';
import {
  clearPreSessionCookie,
  clearSessionCookies,
  PRE_SESSION_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  setPreSessionCookie,
  setSessionCookie,
  setXsrfCookie,
  XSRF_COOKIE,
} from '../../../_shared_/http/sessionCookies.js';
import { AppError } from '../../../_shared_/models/errors.js';
import { parseStrict } from '../../../_shared_/models/validation.js';
import type { AuthService } from '../services/AuthService.js';
import type { JwtTokenService } from '../services/JwtTokenService.js';
import { loginSchema, registerSchema } from '../models/authSchemas.js';

function requestContext(req: Request) {
  const userAgent = req.get('user-agent')?.slice(0, 256);
  return {
    ip: req.ip ?? 'unknown',
    captcha: {
      token: '',
      ...(userAgent === undefined ? {} : { userAgent }),
      ...(req.ip === undefined ? {} : { userIpAddress: req.ip }),
    },
  };
}

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokens: JwtTokenService,
    private readonly csrf: CsrfService,
    private readonly config: AppConfig,
  ) {}

  getCsrf = (req: Request, res: Response): void => {
    const cookies: Record<string, string | undefined> = req.cookies ?? {};
    const claims = this.tokens.verify(cookies[SESSION_COOKIE]);
    const binding = this.csrf.resolveBindingForRequest(
      claims?.jti,
      cookies[PRE_SESSION_COOKIE],
      SESSION_TTL_MS,
    );

    if (binding !== undefined) {
      if (claims !== null) clearPreSessionCookie(res, this.config);
      setXsrfCookie(res, this.config, this.csrf.signXsrf(binding.value), binding.maxAgeMs);
    } else {
      const preSession = this.csrf.createPreSession();
      setPreSessionCookie(res, this.config, preSession.token, preSession.maxAgeMs);
      setXsrfCookie(res, this.config, this.csrf.signXsrf(preSession.nonce), preSession.maxAgeMs);
    }

    res.status(200).json({ data: { status: 'ok' } });
  };

  register = async (req: Request, res: Response): Promise<void> => {
    const input = parseStrict(registerSchema, req.body);
    const context = requestContext(req);
    const user = await this.authService.register(input, {
      ip: context.ip,
      captcha: { ...context.captcha, action: 'register', token: input.captchaToken },
    });
    res.status(201).json({ data: user });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const input = parseStrict(loginSchema, req.body);
    const context = requestContext(req);
    const result = await this.authService.login(input, {
      ip: context.ip,
      captcha: { ...context.captcha, action: 'login', token: input.captchaToken },
    });

    // Rotación del par CSRF ligado al jti de la nueva sesión y borrado de la pre-sesión.
    setSessionCookie(res, this.config, result.token);
    setXsrfCookie(res, this.config, this.csrf.signXsrf(result.jti), result.expiresInSeconds * 1000);
    clearPreSessionCookie(res, this.config);

    res.status(200).json({ data: result.user });
  };

  me = (req: Request, res: Response): void => {
    if (req.auth === undefined) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Sesión no válida');
    }
    res.status(200).json({ data: req.auth.user });
  };

  logout = (_req: Request, res: Response): void => {
    clearSessionCookies(res, this.config);
    res.status(204).end();
  };
}

export const AUTH_COOKIE_NAMES = [SESSION_COOKIE, PRE_SESSION_COOKIE, XSRF_COOKIE] as const;
