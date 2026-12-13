import { Router } from 'express';
import { z } from 'zod';
import { extractRequestGeminiKey, requireAuth } from '../auth/middleware.js';
import type { AppConfig } from '../config.js';
import type { AppDb } from '../db/app-db.js';
import type { DictContext } from '../dict/importer.js';
import { BudgetExceededError, MissingApiKeyError, type GeminiService } from '../gemini/client.js';
import {
  estimatePackGeneration,
  generateDailyPack,
  getLocalDateString,
  getPackByDate,
} from '../packs/generator.js';
import { getSettings } from '../settings/service.js';
import type { FetchLike } from '../sources/types.js';

const GenerateBodySchema = z.object({
  mode: z.enum(['replace', 'add-one']).optional(),
  packDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export function createPacksRouter(
  appDb: AppDb,
  dictCtx: DictContext,
  gemini: GeminiService,
  config: AppConfig,
  fetchImpl?: FetchLike,
): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/today', async (req, res) => {
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : getLocalDateString();
    const pack = await getPackByDate(appDb, date);
    res.json({ date, pack });
  });

  router.post('/estimate', async (req, res) => {
    const mode = req.body?.mode === 'add-one' ? 'add-one' : 'replace';
    const settings = await getSettings(appDb);
    const sessionApiKey = extractRequestGeminiKey(req);
    const estimate = await estimatePackGeneration(
      appDb,
      settings,
      config.geminiApiKeyEnv,
      mode === 'add-one'
        ? { realCount: 0, llmCount: 1, songCount: 0, sessionApiKey }
        : { sessionApiKey },
    );
    res.json(estimate);
  });

  router.post('/generate', async (req, res) => {
    const parsed = GenerateBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid generate request' });
      return;
    }

    const wantsSse = (req.headers.accept || '').includes('text/event-stream');
    const settings = await getSettings(appDb);
    const sessionApiKey = extractRequestGeminiKey(req);

    if (wantsSse) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      try {
        const pack = await generateDailyPack(appDb, dictCtx.db, gemini, settings, {
          mode: parsed.data.mode ?? 'replace',
          packDate: parsed.data.packDate,
          fetchImpl,
          sessionApiKey,
          onProgress: (ev) => sendEvent('progress', ev),
        });
        sendEvent('complete', { pack });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code =
          err instanceof BudgetExceededError
            ? err.code
            : err instanceof MissingApiKeyError
              ? err.code
              : 'GENERATION_FAILED';
        sendEvent('error', { code, error: message });
      } finally {
        res.end();
      }
      return;
    }

    try {
      const pack = await generateDailyPack(appDb, dictCtx.db, gemini, settings, {
        mode: parsed.data.mode ?? 'replace',
        packDate: parsed.data.packDate,
        fetchImpl,
        sessionApiKey,
      });
      res.json({ pack });
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        res.status(402).json({ code: err.code, error: err.message });
        return;
      }
      if (err instanceof MissingApiKeyError) {
        res.status(400).json({ code: err.code, error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  return router;
}
