import { Router } from 'express';
import {
  createAuthMiddleware,
  createOptionalAuthMiddleware,
} from '../../../_shared_/middlewares/authMiddleware.js';
import { requireRole } from '../../../_shared_/middlewares/roleMiddleware.js';
import type { AdoptionsDependencies } from '../dependencies.js';

export function createAnimalsRouter(deps: AdoptionsDependencies): Router {
  const router = Router();
  const optionalAuth = createOptionalAuthMiddleware(deps.authService);
  const requireAuth = createAuthMiddleware(deps.authService);
  const requireAdmin = requireRole('ADMIN');

  router.get('/', optionalAuth, deps.animalsController.list);
  router.get('/:id', optionalAuth, deps.animalsController.getById);
  router.post('/', requireAuth, requireAdmin, deps.animalsController.create);
  router.patch('/:id', requireAuth, requireAdmin, deps.animalsController.update);
  router.delete('/:id', requireAuth, requireAdmin, deps.animalsController.archive);

  return router;
}
