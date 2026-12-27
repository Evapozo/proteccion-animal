import { Router } from 'express';
import { createAuthMiddleware } from '../../../_shared_/controllers/authMiddleware.js';
import type { AuthDependencies } from '../dependencies.js';

export function createAuthRouter(deps: AuthDependencies): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(deps.authService);

  router.get('/csrf', deps.controller.getCsrf);
  router.post('/register', deps.controller.register);
  router.post('/login', deps.controller.login);
  router.get('/me', requireAuth, deps.controller.me);
  router.post('/logout', deps.controller.logout);

  return router;
}
