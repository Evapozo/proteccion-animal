import type { IDBService } from '../../_shared_/db/IDBService.js';
import type { AuthService } from '../auth/services/AuthService.js';
import { UsersRepository } from '../auth/repositories/UsersRepository.js';
import { AnimalsController } from './controllers/AnimalsController.js';
import { AnimalsRepository } from './repositories/AnimalsRepository.js';
import { AnimalsService } from './services/AnimalsService.js';

export interface AdoptionsDependencies {
  readonly authService: AuthService;
  readonly animalsService: AnimalsService;
  readonly animalsController: AnimalsController;
}

export function createAdoptionsDependencies(
  db: IDBService,
  authService: AuthService,
): AdoptionsDependencies {
  const animals = new AnimalsRepository(db);
  const users = new UsersRepository(db);
  const animalsService = new AnimalsService(animals, users, db);
  const animalsController = new AnimalsController(animalsService);
  return { authService, animalsService, animalsController };
}
