import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { initCredentialsFromEnv, resetAuthIfRequested } from './auth/session.js';
import { loadConfig, type AppConfig } from './config.js';
import type { AppDb } from './db/app-db.js';
import { openAppDatabase } from './db/database.js';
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
  db: AppDb;
  dictCtx: DictContext;
  gemini: GeminiService;
  config: AppConfig;
}

function createCorsMiddleware(allowedOrigins: string[]) {
  const allowSet = new Set(allowedOrigins.map((o) => o.replace(/\/+$/, '')));

  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin?.replace(/\/+$/, '');
    if (origin && allowSet.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Gemini-Key, Accept',
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      if (!origin || allowSet.has(origin)) {
        res.status(204).end();
        return;
      }
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }

    next();
  };
}

export async function createApp(overrides: CreateAppOptions = {}): Promise<AppInstance> {
  const { fetchImpl, geminiTransport, geminiRetryBaseDelayMs, ...configOverrides } = overrides;
  const config: AppConfig = { ...loadConfig(), ...configOverrides };
  const db = await openAppDatabase(config);
  await seedGrammarPoints(db);
  await resetAuthIfRequested(db, config.resetAuth);
  await initCredentialsFromEnv(db, config.appUsernameEnv, config.appPasswordEnv);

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
      crossOriginResourcePolicy: false,
    }),
  );
  app.use(createCorsMiddleware(config.allowedOrigins));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: '0.2.0', dbDriver: db.driver });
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

  // Global JSON error handler (catches async Express 5 errors cleanly without leaking headers/keys)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    }
  });

  return { app, db, dictCtx, gemini, config };
}
