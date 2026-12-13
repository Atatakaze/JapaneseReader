import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import type { AppDb } from '../db/app-db.js';
import type { DictContext } from '../dict/importer.js';
import { getSettings } from '../settings/service.js';
import { getSourceHealthMap, recordSourceHealth } from '../sources/health.js';
import { nhkEasyImporter } from '../sources/nhk-easy.js';
import { fetchRealArticles } from '../sources/registry.js';
import { createRssImporter } from '../sources/rss.js';
import { shinobiImporter } from '../sources/shinobi.js';
import type { ArticleImporter, FetchLike } from '../sources/types.js';
import { yomimaruImporter } from '../sources/yomimaru.js';

const TestSourceSchema = z.object({
  source: z.enum(['yomimaru', 'shinobi', 'nhk-easy', 'rss']),
  rssId: z.string().optional(),
  url: z.string().url().optional(),
  name: z.string().optional(),
  category: z.string().optional(),
});

const ImportNowSchema = z.object({
  count: z.number().int().min(1).max(5).optional(),
});

export function createSourcesRouter(
  appDb: AppDb,
  dictCtx: DictContext,
  fetchImpl?: FetchLike,
): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/status', async (_req, res) => {
    res.json({ health: await getSourceHealthMap(appDb) });
  });

  router.post('/test', async (req, res) => {
    const parsed = TestSourceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid test request' });
      return;
    }

    const settings = await getSettings(appDb);
    let importer: ArticleImporter;

    if (parsed.data.source === 'yomimaru') {
      importer = yomimaruImporter;
    } else if (parsed.data.source === 'shinobi') {
      importer = shinobiImporter;
    } else if (parsed.data.source === 'nhk-easy') {
      importer = nhkEasyImporter;
    } else {
      const feed = parsed.data.rssId
        ? settings.sources.customRss.find((f) => f.id === parsed.data.rssId)
        : parsed.data.url
          ? {
              id: 'ad-hoc',
              name: parsed.data.name || 'Custom RSS',
              url: parsed.data.url,
              category: parsed.data.category || 'news',
              enabled: true,
            }
          : undefined;

      if (!feed) {
        res.status(400).json({ error: 'Missing RSS feed url or rssId' });
        return;
      }
      importer = createRssImporter(feed);
    }

    try {
      const items = await importer.fetchList({
        level: settings.level,
        categories: settings.categories,
        limit: 5,
        fetchImpl,
      });
      const health = await recordSourceHealth(appDb, importer.id, {
        status: 'ok',
        lastError: null,
        itemCount: items.length,
      });
      res.json({
        ok: true,
        sourceId: importer.id,
        count: items.length,
        sampleTitles: items.slice(0, 3).map((i) => i.title),
        health,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const health = await recordSourceHealth(appDb, importer.id, {
        status: 'warning',
        lastError: msg,
        itemCount: 0,
      });
      res.json({
        ok: false,
        sourceId: importer.id,
        count: 0,
        sampleTitles: [],
        error: msg,
        health,
      });
    }
  });

  router.post('/import-now', async (req, res) => {
    const parsed = ImportNowSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid count' });
      return;
    }

    const settings = await getSettings(appDb);
    const result = await fetchRealArticles(appDb, dictCtx.db, settings, {
      count: parsed.data.count ?? 1,
      fetchImpl,
      politeDelayMs: fetchImpl ? 0 : 300,
    });

    res.json({
      imported: result.articles.map((a) => ({
        id: a.id,
        title: a.title,
        source: a.source,
        level: a.level,
        category: a.category,
      })),
      warnings: result.warnings,
    });
  });

  return router;
}
