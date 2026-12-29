import { Router } from 'express';
import { createAuthMiddleware } from '../../../_shared_/middlewares/authMiddleware.js';
import { requireRole } from '../../../_shared_/middlewares/roleMiddleware.js';
import type { AuthDependencies } from '../dependencies.js';

export function createUsersRouter(deps: AuthDependencies): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.authService);
  const requireAdmin = requireRole('ADMIN');

  router.get('/', requireAuth, requireAdmin, deps.usersController.list);
  router.patch('/:id', requireAuth, requireAdmin, deps.usersController.patch);

  return router;
}
