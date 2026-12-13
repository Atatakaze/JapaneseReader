import { Router } from 'express';
import { z } from 'zod';
import {
  createAndAnalyzeArticle,
  deleteArticle,
  getArticleDetail,
  listArticles,
  setArticleRead,
} from '../articles/service.js';
import { requireAuth } from '../auth/middleware.js';
import type { AppDb } from '../db/app-db.js';
import type { DictContext } from '../dict/importer.js';
import { JLPT_LEVELS } from '../settings/schema.js';

const CreateArticleSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(300),
  body: z.string().trim().min(1, 'Article body is required').max(40_000),
  source: z.string().trim().min(1).max(60).optional(),
  url: z.string().trim().url().max(500).nullable().optional(),
  isAiGenerated: z.boolean().optional(),
  category: z.string().trim().min(1).max(40).optional(),
  level: z.enum(JLPT_LEVELS).optional(),
  publishedAt: z.string().max(60).nullable().optional(),
});

const MarkReadSchema = z.object({
  isRead: z.boolean(),
});

export function createArticlesRouter(appDb: AppDb, dictCtx: DictContext): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/', async (req, res) => {
    const source =
      typeof req.query.source === 'string' && req.query.source ? req.query.source : undefined;
    const category =
      typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined;
    const level =
      typeof req.query.level === 'string' && req.query.level ? req.query.level : undefined;
    const readParam = typeof req.query.isRead === 'string' ? req.query.isRead : undefined;
    const isRead = readParam === 'true' ? true : readParam === 'false' ? false : undefined;
    const limit =
      typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined;

    const articles = await listArticles(appDb, {
      source,
      category,
      level,
      isRead,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    res.json({ articles });
  });

  router.post('/', async (req, res) => {
    const parsed = CreateArticleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid article' });
      return;
    }

    try {
      const article = await createAndAnalyzeArticle(appDb, dictCtx.db, parsed.data);
      res.status(201).json(article);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('UNIQUE constraint failed: articles.url')) {
        res.status(409).json({ error: 'An article with this URL already exists' });
        return;
      }
      throw err;
    }
  });

  router.get('/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }

    const article = await getArticleDetail(appDb, id);
    if (!article) {
      res.status(404).json({ error: 'Article not found' });
      return;
    }
    res.json(article);
  });

  router.patch('/:id/read', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }

    const parsed = MarkReadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid isRead payload' });
      return;
    }

    const updated = await setArticleRead(appDb, id, parsed.data.isRead);
    if (!updated) {
      res.status(404).json({ error: 'Article not found' });
      return;
    }
    res.json({ ok: true, isRead: parsed.data.isRead });
  });

  router.delete('/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }

    const deleted = await deleteArticle(appDb, id);
    if (!deleted) {
      res.status(404).json({ error: 'Article not found' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
