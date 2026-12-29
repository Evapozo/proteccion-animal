import type { AppConfig } from '../../../../app_init/config.js';
import type { AuthSession, SessionVerifier } from '../../../_shared_/middlewares/authMiddleware.js';
import type { RateLimiter } from '../../../_shared_/services/RateLimiter.js';
import { AppError, RateLimitError } from '../../../_shared_/models/errors.js';
import type { CaptchaCheckContext, CaptchaService } from './CaptchaService.js';
import type { IssuedToken, JwtTokenService } from './JwtTokenService.js';
import type { PasswordHasherService } from './PasswordHasherService.js';
import { toUserDTO, type UserDTO } from '../models/AuthDTO.js';
import type { LoginInput, RegisterInput } from '../models/authSchemas.js';
import type { UsersRepository } from '../repositories/UsersRepository.js';

export interface AuthRequestContext {
  readonly ip: string;
  readonly captcha: CaptchaCheckContext;
}

export interface LoginResult extends IssuedToken {
  readonly user: UserDTO;
}

const INVALID_CREDENTIALS = () => new AppError(401, 'UNAUTHENTICATED', 'Credenciales inválidas');

export class AuthService implements SessionVerifier {
  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasherService,
    private readonly tokens: JwtTokenService,
    private readonly captcha: CaptchaService,
    private readonly limiter: RateLimiter,
    private readonly config: AppConfig,
  ) {}

  async register(input: RegisterInput, context: AuthRequestContext): Promise<UserDTO> {
    const ipKey = `register-ip:${context.ip}`;
    const limit = this.limiter.consume(ipKey, this.config.auth.rateLimit.registerIpMax);
    if (!limit.allowed) throw new RateLimitError(limit.retryAfterSeconds);

    await this.captcha.verify({ ...context.captcha, action: 'register' });
    const passwordHash = await this.hasher.hash(input.password);
    const row = await this.users.create({
      name: input.name,
      email: input.email,
      passwordHash,
    });
    return toUserDTO(row);
  }

  async login(input: LoginInput, context: AuthRequestContext): Promise<LoginResult> {
    const ipKey = `login-ip:${context.ip}`;

    const ipLimit = this.limiter.consume(ipKey, this.config.auth.rateLimit.loginIpMax);

    if (!ipLimit.allowed) {
      throw new RateLimitError(ipLimit.retryAfterSeconds);
    }

    const accountKey = `login-account:${input.email}`;

    const reservation = this.limiter.reserve(
      accountKey,
      this.config.auth.rateLimit.loginAccountMaxFailures,
    );

    if (!reservation.allowed) {
      throw new RateLimitError(reservation.retryAfterSeconds);
    }

    try {
      await this.captcha.verify({
        ...context.captcha,
        action: 'login',
      });

      const user = await this.users.findByEmail(input.email);

      if (user === null) {
        await this.hasher.verifyDummy(input.password);

        reservation.finish('failure');

        throw INVALID_CREDENTIALS();
      }

      const matches = await this.hasher.verify(input.password, user.password_hash);

      if (!matches || !user.active) {
        reservation.finish('failure');

        throw INVALID_CREDENTIALS();
      }

      const result = {
        user: toUserDTO(user),
        ...this.tokens.issue(user.id),
      };

      reservation.finish('success');

      return result;
    } finally {
      // Si CAPTCHA, PostgreSQL u otra dependencia falla,
      // liberar la reserva sin contar un fallo de contraseña.
      reservation.finish('cancel');
    }
  }

  /** Relee el estado y rol actuales de la cuenta en cada petición protegida. */
  async verifySession(token: string | undefined): Promise<AuthSession | null> {
    const claims = this.tokens.verify(token);
    if (claims === null) return null;
    const user = await this.users.findById(claims.userId);
    if (user === null || !user.active) return null;
    return { user: toUserDTO(user), jti: claims.jti };
  }
}
