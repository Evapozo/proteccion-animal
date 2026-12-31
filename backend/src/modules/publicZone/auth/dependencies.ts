import type { AppConfig } from '../../../app_init/config.js';
import type { IDBService } from '../../_shared_/db/IDBService.js';
import { CsrfService } from '../../_shared_/services/CsrfService.js';
import { RateLimiter } from '../../_shared_/services/RateLimiter.js';
import { AuthController } from './controllers/AuthController.js';
import { UsersController } from './controllers/UsersController.js';
import { AuthService } from './services/AuthService.js';
import { UsersService } from './services/UsersService.js';
import { RecaptchaEnterpriseService, type CaptchaService } from './services/CaptchaService.js';
import { JwtTokenService } from './services/JwtTokenService.js';
import { PasswordHasherService } from './services/PasswordHasherService.js';
import { UsersRepository } from './repositories/UsersRepository.js';

export interface AuthDependencies {
  readonly csrfService: CsrfService;
  readonly jwtTokenService: JwtTokenService;
  readonly captchaService: CaptchaService;
  readonly authService: AuthService;
  readonly usersService: UsersService;
  readonly controller: AuthController;
  readonly usersController: UsersController;
}

export function createAuthDependencies(
  db: IDBService,
  config: AppConfig,
  captchaOverride?: CaptchaService,
): AuthDependencies {
  const users = new UsersRepository(db);
  const hasher = new PasswordHasherService();
  const jwtTokenService = new JwtTokenService(config.auth);
  const csrfService = new CsrfService(config.auth);
  const captchaService = captchaOverride ?? new RecaptchaEnterpriseService(config.auth.captcha);
  const limiter = new RateLimiter(config.auth.rateLimit.windowMs);
  const authService = new AuthService(
    users,
    hasher,
    jwtTokenService,
    captchaService,
    limiter,
    config,
  );
  const usersService = new UsersService(users, db);
  const controller = new AuthController(authService, jwtTokenService, csrfService, config);
  const usersController = new UsersController(usersService);
  return {
    csrfService,
    jwtTokenService,
    captchaService,
    authService,
    usersService,
    controller,
    usersController,
  };
}
