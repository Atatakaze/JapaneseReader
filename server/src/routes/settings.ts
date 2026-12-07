import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth } from '../auth/middleware.js';
import type { AppConfig } from '../config.js';
import { getPublicSettings, updateSettings } from '../settings/service.js';

export function createSettingsRouter(db: DatabaseSync, config: AppConfig): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', (_req, res) => {
    res.json(getPublicSettings(db, config.geminiApiKeyEnv));
  });

  const handleUpdate = (req: Parameters<Router['put']>[1] extends (...args: infer A) => unknown ? A[0] : never, res: Parameters<Router['put']>[1] extends (...args: infer A) => unknown ? A[1] : never) => {
    const result = updateSettings(db, req.body, config.geminiApiKeyEnv);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.settings);
  };

  router.put('/', (req, res) => handleUpdate(req, res));
  router.patch('/', (req, res) => handleUpdate(req, res));

  return router;
}
