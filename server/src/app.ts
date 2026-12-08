import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { DatabaseSync } from 'node:sqlite';
import { initPasswordFromEnv } from './auth/session.js';
import { loadConfig, type AppConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { seedGrammarPoints } from './dict/grammar.js';
import { createDictContext, type DictContext } from './dict/importer.js';
import { GeminiService, type GeminiTransport } from './gemini/client.js';
import { createArticlesRouter } from './routes/articles.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createDictRouter } from './routes/dict.js';
import { createPacksRouter } from './routes/packs.js';
import { createSavedWordsRouter } from './routes/saved-words.js';
import { createSettingsRouter } from './routes/settings.js';
import { createSourcesRouter } from './routes/sources.js';
import { createUsageRouter } from './routes/usage.js';
import type { FetchLike } from './sources/types.js';

export interface CreateAppOptions extends Partial<AppConfig> {
  fetchImpl?: FetchLike;
  geminiTransport?: GeminiTransport;
  geminiRetryBaseDelayMs?: number;
}

export interface AppInstance {
  app: Express;
  db: DatabaseSync;
  dictCtx: DictContext;
  gemini: GeminiService;
  config: AppConfig;
}

export function createApp(overrides: CreateAppOptions = {}): AppInstance {
  const { fetchImpl, geminiTransport, geminiRetryBaseDelayMs, ...configOverrides } = overrides;
  const config: AppConfig = { ...loadConfig(), ...configOverrides };
  const db = openDatabase(config.dbPath);
  seedGrammarPoints(db);
  initPasswordFromEnv(db, config.appPasswordEnv);

  const dictCtx = createDictContext(config.dictDbPath);
  const gemini = new GeminiService(
    db,
    config.geminiApiKeyEnv,
    geminiTransport,
    geminiRetryBaseDelayMs,
  );

  const app = express();
  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: '0.1.0' });
  });

  app.use('/api/auth', createAuthRouter(db, config));
  app.use('/api/settings', createSettingsRouter(db, config));
  app.use('/api/usage', createUsageRouter(db));
  app.use('/api/dict', createDictRouter(db, dictCtx));
  app.use('/api/articles', createArticlesRouter(db, dictCtx));
  app.use('/api/saved-words', createSavedWordsRouter(db));
  app.use('/api/sources', createSourcesRouter(db, dictCtx, fetchImpl));
  app.use('/api/packs', createPacksRouter(db, dictCtx, gemini, config, fetchImpl));
  app.use('/api', createChatRouter(db, gemini));

  if (fs.existsSync(config.staticDir)) {
    app.use(express.static(config.staticDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(config.staticDir, 'index.html'));
    });
  }

  return { app, db, dictCtx, gemini, config };
}
