import { z } from 'zod';
import type { AppConfig } from '../../../../app_init/config.js';
import { AppError } from '../../../_shared_/models/errors.js';

export interface CaptchaCheckContext {
  readonly token: string;
  readonly userIpAddress?: string;
  readonly userAgent?: string;
  readonly action: 'register' | 'login' | 'adoption_request';
}

export interface CaptchaService {
  verify(context: CaptchaCheckContext): Promise<void>;
}

const TOKEN_MAX_AGE_MS = 2 * 60 * 1000;
const CLOCK_SKEW_MS = 5000;

const assessmentSchema = z.object({
  tokenProperties: z
    .object({
      valid: z.boolean().optional(),
      hostname: z.string().optional(),
      createTime: z.string().optional(),
      action: z.string().optional(),
    })
    .optional(),
  riskAnalysis: z.object({ score: z.number().min(0).max(1).optional() }).optional(),
});

export class RecaptchaEnterpriseService implements CaptchaService {
  private readonly endpoint: string | undefined;

  constructor(
    private readonly config: AppConfig['auth']['captcha'],
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (
      config.projectId !== undefined &&
      config.apiKey !== undefined &&
      config.siteKey !== undefined
    ) {
      this.endpoint = `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/assessments?key=${encodeURIComponent(config.apiKey)}`;
    }
  }

  async verify(context: CaptchaCheckContext): Promise<void> {
    if (this.endpoint === undefined || this.config.siteKey === undefined) {
      // Sin configuración no existe bypass: el proveedor se considera no disponible.
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          event: {
            token: context.token,
            siteKey: this.config.siteKey,
            ...(context.userAgent === undefined ? {} : { userAgent: context.userAgent }),
            ...(context.userIpAddress === undefined
              ? {}
              : { userIpAddress: context.userIpAddress }),
            // Los widgets checkbox con renderizado explícito no admiten actions
            // (docs oficiales); solo se envía si se configura explícitamente.
            ...(this.config.expectedAction === undefined
              ? {}
              : { expectedAction: this.config.expectedAction }),
          },
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!response.ok) {
        throw new Error('Respuesta no satisfactoria del proveedor');
      }
    } catch {
      // Nunca registrar tokens, claves, URL ni respuesta completa del proveedor.
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }

    let assessment: z.infer<typeof assessmentSchema>;
    try {
      assessment = assessmentSchema.parse(await response.json());
    } catch {
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'Servicio de verificación no disponible');
    }

    const invalid = new AppError(400, 'VALIDATION_ERROR', 'Verificación CAPTCHA inválida');
    const properties = assessment.tokenProperties;
    if (properties?.valid !== true) throw invalid;
    if (properties.hostname !== this.config.allowedHostname) throw invalid;

    if (properties.createTime === undefined) throw invalid;
    const createdAt = Date.parse(properties.createTime);
    if (!Number.isFinite(createdAt)) throw invalid;
    const ageMs = Date.now() - createdAt;
    if (ageMs < -CLOCK_SKEW_MS || ageMs > TOKEN_MAX_AGE_MS) throw invalid;

    const score = assessment.riskAnalysis?.score;
    if (score === undefined || score < this.config.scoreThreshold) throw invalid;

    if (
      this.config.expectedAction !== undefined &&
      properties.action !== this.config.expectedAction
    ) {
      throw invalid;
    }
  }
}
