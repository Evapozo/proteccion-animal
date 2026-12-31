import { Router } from 'express';
import { createAuthMiddleware } from '../../../_shared_/middlewares/authMiddleware.js';
import { requireRole } from '../../../_shared_/middlewares/roleMiddleware.js';
import type { AdoptionsDependencies } from '../dependencies.js';

export function createAdoptionRequestsRouter(deps: AdoptionsDependencies): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.authService);
  const requireUser = requireRole('USER');
  const requireAdmin = requireRole('ADMIN');

  router.post('/', requireAuth, requireUser, deps.adoptionRequestsController.create);
  router.get('/', requireAuth, deps.adoptionRequestsController.list);
  router.patch(
    '/:id/status',
    requireAuth,
    requireAdmin,
    deps.adoptionRequestsController.updateStatus,
  );
  router.get('/:id/history', requireAuth, deps.adoptionRequestsController.listHistory);

  return router;
}
