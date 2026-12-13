import { Router, type Request, type Response } from 'express';
import { extractRequestGeminiKey, requireAuth } from '../auth/middleware.js';
import type { AppConfig } from '../config.js';
import type { AppDb } from '../db/app-db.js';
import { getPublicSettings, updateSettings } from '../settings/service.js';

export function createSettingsRouter(db: AppDb, config: AppConfig): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', async (req, res) => {
    const sessionKey = extractRequestGeminiKey(req);
    res.json(await getPublicSettings(db, config.geminiApiKeyEnv, sessionKey));
  });

  const handleUpdate = async (req: Request, res: Response): Promise<void> => {
    const sessionKey = extractRequestGeminiKey(req);
    const result = await updateSettings(db, req.body, config.geminiApiKeyEnv, sessionKey);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.settings);
  };

  router.put('/', handleUpdate);
  router.patch('/', handleUpdate);

  return router;
}
