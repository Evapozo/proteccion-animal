import type { Response } from 'express';
import type { AppConfig } from '../../../app_init/config.js';

export const SESSION_COOKIE = 'pa_session';
export const PRE_SESSION_COOKIE = 'pa_pre_session';
export const XSRF_COOKIE = 'XSRF-TOKEN';
export const XSRF_HEADER = 'x-xsrf-token';

export const SESSION_TTL_MS = 30 * 60 * 1000;

function attributes(config: AppConfig) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.nodeEnv === 'production',
    path: '/' as const,
  };
}

export function setSessionCookie(res: Response, config: AppConfig, token: string): void {
  res.cookie(SESSION_COOKIE, token, { ...attributes(config), maxAge: SESSION_TTL_MS });
}

export function setPreSessionCookie(
  res: Response,
  config: AppConfig,
  token: string,
  maxAgeMs: number,
): void {
  res.cookie(PRE_SESSION_COOKIE, token, { ...attributes(config), maxAge: maxAgeMs });
}

export function setXsrfCookie(
  res: Response,
  config: AppConfig,
  token: string,
  maxAgeMs: number,
): void {
  res.cookie(XSRF_COOKIE, token, {
    ...attributes(config),
    httpOnly: false,
    maxAge: maxAgeMs,
  });
}

export function clearPreSessionCookie(res: Response, config: AppConfig): void {
  res.clearCookie(PRE_SESSION_COOKIE, attributes(config));
}

export function clearSessionCookies(res: Response, config: AppConfig): void {
  const base = attributes(config);
  res.clearCookie(SESSION_COOKIE, base);
  res.clearCookie(PRE_SESSION_COOKIE, base);
  res.clearCookie(XSRF_COOKIE, { ...base, httpOnly: false });
}
