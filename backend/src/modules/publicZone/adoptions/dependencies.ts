import type { AppConfig } from '../../../app_init/config.js';
import type { IDBService } from '../../_shared_/db/IDBService.js';
import { RateLimiter } from '../../_shared_/services/RateLimiter.js';
import type { AuthService } from '../auth/services/AuthService.js';
import type { CaptchaService } from '../auth/services/CaptchaService.js';
import { UsersRepository } from '../auth/repositories/UsersRepository.js';
import { AnimalsController } from './controllers/AnimalsController.js';
import { AdoptionRequestsController } from './controllers/AdoptionRequestsController.js';
import { AnimalsRepository } from './repositories/AnimalsRepository.js';
import { AdoptionRequestsRepository } from './repositories/AdoptionRequestsRepository.js';
import { AnimalsService } from './services/AnimalsService.js';
import { AdoptionRequestsService } from './services/AdoptionRequestsService.js';

export interface AdoptionsDependencies {
  readonly authService: AuthService;
  readonly animalsService: AnimalsService;
  readonly animalsController: AnimalsController;
  readonly adoptionRequestsService: AdoptionRequestsService;
  readonly adoptionRequestsController: AdoptionRequestsController;
}

export function createAdoptionsDependencies(
  db: IDBService,
  authService: AuthService,
  captchaService: CaptchaService,
  config: AppConfig,
): AdoptionsDependencies {
  const animals = new AnimalsRepository(db);
  const users = new UsersRepository(db);
  const adoptionRequests = new AdoptionRequestsRepository(db);
  const adoptionLimiter = new RateLimiter(config.auth.rateLimit.adoptionRequestWindowMs);
  const animalsService = new AnimalsService(animals, users, db);
  const adoptionRequestsService = new AdoptionRequestsService(
    adoptionRequests,
    animals,
    users,
    captchaService,
    adoptionLimiter,
    config.auth.rateLimit.adoptionRequestAccountMax,
    db,
  );
  const animalsController = new AnimalsController(animalsService);
  const adoptionRequestsController = new AdoptionRequestsController(adoptionRequestsService);
  return {
    authService,
    animalsService,
    animalsController,
    adoptionRequestsService,
    adoptionRequestsController,
  };
}
