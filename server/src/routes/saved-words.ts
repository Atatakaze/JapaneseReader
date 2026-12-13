import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import type { AppDb } from '../db/app-db.js';
import {
  deleteSavedWord,
  exportSavedWordsCsv,
  listSavedWords,
  saveWord,
} from '../saved-words/service.js';

const SaveWordSchema = z.object({
  dictEntryId: z.string().max(40).nullable().optional(),
  headword: z.string().trim().min(1).max(120),
  reading: z.string().trim().min(1).max(120),
  meaning: z.string().trim().min(1).max(1000),
  jlptLevel: z.string().max(10).nullable().optional(),
  articleId: z.number().int().positive().nullable().optional(),
  contextSentence: z.string().max(1000).nullable().optional(),
});

export function createSavedWordsRouter(appDb: AppDb): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/', async (_req, res) => {
    res.json({ words: await listSavedWords(appDb) });
  });

  router.get('/export.csv', async (_req, res) => {
    const csv = await exportSavedWordsCsv(appDb);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="saved-words.csv"');
    res.send(csv);
  });

  router.post('/', async (req, res) => {
    const parsed = SaveWordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid word payload' });
      return;
    }

    const word = await saveWord(appDb, parsed.data);
    res.status(201).json(word);
  });

  router.delete('/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid word ID' });
      return;
    }

    const deleted = await deleteSavedWord(appDb, id);
    if (!deleted) {
      res.status(404).json({ error: 'Saved word not found' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
