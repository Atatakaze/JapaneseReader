import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth } from '../auth/middleware.js';
import { getSettings } from '../settings/service.js';
import { getUsageSummary } from '../usage/service.js';

export function createUsageRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/summary', (_req, res) => {
    const settings = getSettings(db);
    res.json(getUsageSummary(db, settings));
  });

  return router;
}
