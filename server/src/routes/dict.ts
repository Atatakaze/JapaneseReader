import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import type { AppDb } from '../db/app-db.js';
import { getDictionaryStatus } from '../dict/dictionary-db.js';
import { getGrammarById, getGrammarCount, searchGrammar } from '../dict/grammar.js';
import {
  startBackgroundDictionaryImport,
  type DictContext,
  type DictImportMode,
} from '../dict/importer.js';
import {
  getKanjiByChar,
  getWordById,
  lookupWordByTerm,
  searchKanji,
  searchWords,
} from '../dict/search.js';
import { tokenizeText } from '../nlp/tokenizer.js';

const ImportBodySchema = z.object({
  mode: z.enum(['common', 'full']).optional(),
});

const TokenizeBodySchema = z.object({
  text: z.string().max(10_000),
});

export function createDictRouter(appDb: AppDb, dictCtx: DictContext): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/status', async (_req, res) => {
    const dictStatus = getDictionaryStatus(dictCtx.db);
    const grammarCount = await getGrammarCount(appDb);
    res.json({
      ...dictStatus,
      grammarCount,
      importJob: dictCtx.importJob,
    });
  });

  router.post('/import', (req, res) => {
    const parsed = ImportBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid import mode' });
      return;
    }

    const mode: DictImportMode = parsed.data.mode ?? 'full';
    const started = startBackgroundDictionaryImport(dictCtx, mode);
    if (!started) {
      res.status(409).json({ error: 'Dictionary import is already running' });
      return;
    }

    res.status(202).json({ started: true, mode });
  });

  router.get('/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const tab = typeof req.query.tab === 'string' ? req.query.tab : 'words';
    const level = typeof req.query.level === 'string' ? req.query.level : undefined;

    if (tab === 'words') {
      res.json({ tab, query: q, results: searchWords(dictCtx.db, q) });
      return;
    }

    if (tab === 'kanji') {
      res.json({ tab, query: q, results: searchKanji(dictCtx.db, q) });
      return;
    }

    if (tab === 'grammar') {
      res.json({ tab, query: q, results: await searchGrammar(appDb, q, level) });
      return;
    }

    res.status(400).json({ error: 'Invalid tab; expected words, kanji, or grammar' });
  });

  router.get('/lookup', (req, res) => {
    const term = typeof req.query.term === 'string' ? req.query.term : '';
    const reading = typeof req.query.reading === 'string' ? req.query.reading : undefined;
    const entry = lookupWordByTerm(dictCtx.db, term, reading);
    res.json({
      term,
      reading: reading ?? null,
      entry,
      jishoUrl: `https://jisho.org/search/${encodeURIComponent(term)}`,
      weblioUrl: `https://www.weblio.jp/content/${encodeURIComponent(term)}`,
    });
  });

  router.get('/word/:id', (req, res) => {
    const detail = getWordById(dictCtx.db, req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Word not found' });
      return;
    }
    res.json(detail);
  });

  router.get('/kanji/:char', (req, res) => {
    const detail = getKanjiByChar(dictCtx.db, req.params.char);
    if (!detail) {
      res.status(404).json({ error: 'Kanji not found' });
      return;
    }
    res.json(detail);
  });

  router.get('/grammar/:id', async (req, res) => {
    const detail = await getGrammarById(appDb, req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Grammar point not found' });
      return;
    }
    res.json(detail);
  });

  router.post('/tokenize', async (req, res) => {
    const parsed = TokenizeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid text payload' });
      return;
    }
    const tokens = await tokenizeText(parsed.data.text);
    res.json({ tokens });
  });

  return router;
}
