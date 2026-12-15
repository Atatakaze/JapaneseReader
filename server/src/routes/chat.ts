import { Router } from 'express';
import { z } from 'zod';
import { extractRequestGeminiKey, requireAuth } from '../auth/middleware.js';
import {
  clearChatMessages,
  explainDictionaryItem,
  listChatMessages,
  sendArticleChat,
  sendPracticeChat,
} from '../chat/service.js';
import type { AppDb } from '../db/app-db.js';
import { BudgetExceededError, MissingApiKeyError, type GeminiService } from '../gemini/client.js';

const ChatBodySchema = z.object({
  message: z.string().trim().min(1, 'Message is required').max(2000),
  attachedSentence: z.string().max(1000).nullable().optional(),
});

const ExplainBodySchema = z.object({
  kind: z.enum(['word', 'kanji', 'grammar']),
  term: z.string().trim().min(1).max(200),
  id: z.string().max(100).optional(),
  context: z.string().max(500).optional(),
});

const PracticeChatBodySchema = z.object({
  message: z.string().trim().min(1, 'Message is required').max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .max(40)
    .optional(),
});

export function createChatRouter(appDb: AppDb, gemini: GeminiService): Router {
  const router = Router();
  router.use(requireAuth(appDb));

  router.get('/articles/:id/chat', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }
    res.json({ messages: await listChatMessages(appDb, id) });
  });

  router.delete('/articles/:id/chat', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }
    await clearChatMessages(appDb, id);
    res.json({ ok: true });
  });

  router.post('/articles/:id/chat', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid article ID' });
      return;
    }

    const parsed = ChatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message' });
      return;
    }

    const wantsSse = (req.headers.accept || '').includes('text/event-stream');
    const sessionApiKey = extractRequestGeminiKey(req);

    if (wantsSse) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      try {
        const result = await sendArticleChat(appDb, gemini, id, {
          ...parsed.data,
          sessionApiKey,
        });
        const text = result.assistantMessage.content;
        const chunkSize = 48;
        for (let i = 0; i < text.length; i += chunkSize) {
          res.write(
            `event: delta\ndata: ${JSON.stringify({ chunk: text.slice(i, i + chunkSize) })}\n\n`,
          );
        }
        res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code =
          err instanceof BudgetExceededError
            ? err.code
            : err instanceof MissingApiKeyError
              ? err.code
              : 'CHAT_FAILED';
        res.write(`event: error\ndata: ${JSON.stringify({ code, error: message })}\n\n`);
      } finally {
        res.end();
      }
      return;
    }

    try {
      const result = await sendArticleChat(appDb, gemini, id, {
        ...parsed.data,
        sessionApiKey,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        res.status(402).json({ code: err.code, error: err.message });
        return;
      }
      if (err instanceof MissingApiKeyError) {
        res.status(400).json({ code: err.code, error: err.message });
        return;
      }
      if (err instanceof Error && err.message === 'ARTICLE_NOT_FOUND') {
        res.status(404).json({ error: 'Article not found' });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Chat failed' });
    }
  });

  router.post('/dict/explain', async (req, res) => {
    const parsed = ExplainBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid explain request' });
      return;
    }

    const sessionApiKey = extractRequestGeminiKey(req);

    try {
      const result = await explainDictionaryItem(appDb, gemini, {
        ...parsed.data,
        sessionApiKey,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        res.status(402).json({ code: err.code, error: err.message });
        return;
      }
      if (err instanceof MissingApiKeyError) {
        res.status(400).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Explain failed' });
    }
  });

  router.post('/practice-chat', async (req, res) => {
    const parsed = PracticeChatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message' });
      return;
    }

    const sessionApiKey = extractRequestGeminiKey(req);

    try {
      const result = await sendPracticeChat(appDb, gemini, {
        message: parsed.data.message,
        history: parsed.data.history,
        sessionApiKey,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        res.status(402).json({ code: err.code, error: err.message });
        return;
      }
      if (err instanceof MissingApiKeyError) {
        res.status(400).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Practice chat failed' });
    }
  });

  return router;
}
