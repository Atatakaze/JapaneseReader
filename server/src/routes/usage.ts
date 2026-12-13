import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import type { AppDb } from '../db/app-db.js';
import { getSettings } from '../settings/service.js';
import { getUsageSummary } from '../usage/service.js';

export function createUsageRouter(db: AppDb): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/summary', async (_req, res) => {
    const settings = await getSettings(db);
    res.json(await getUsageSummary(db, settings));
  });

  return router;
}
