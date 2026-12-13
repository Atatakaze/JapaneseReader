import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  clearSessionCookie,
  extractSessionToken,
  requireAuth,
  setSessionCookie,
  shouldUseSecureCookie,
} from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  createSession,
  deleteOtherSessions,
  deleteSession,
  getStoredPasswordHash,
  getStoredUsername,
  isPasswordInitialized,
  normalizeUsername,
  saveCredentials,
  savePasswordHash,
  validateSession,
} from '../auth/session.js';
import type { AppConfig } from '../config.js';
import type { AppDb } from '../db/app-db.js';

const SetupBodySchema = z
  .object({
    username: z.string().trim().min(1, 'Username is required').max(64),
    apiKey: z.string().min(8, 'Gemini API key must be at least 8 characters').max(300).optional(),
    password: z.string().min(8, 'Secret must be at least 8 characters').max(300).optional(),
  })
  .refine((d) => Boolean(d.apiKey || d.password), {
    message: 'Gemini API key is required',
  });

const LoginBodySchema = z
  .object({
    username: z.string().trim().min(1, 'Username is required').max(64),
    apiKey: z.string().min(1).max(300).optional(),
    password: z.string().min(1).max(300).optional(),
  })
  .refine((d) => Boolean(d.apiKey || d.password), {
    message: 'Gemini API key is required',
  });

const RotateKeySchema = z
  .object({
    currentApiKey: z.string().min(1).max(300).optional(),
    newApiKey: z.string().min(8, 'New key must be at least 8 characters').max(300).optional(),
    currentPassword: z.string().min(1).max(300).optional(),
    newPassword: z.string().min(8, 'New key must be at least 8 characters').max(300).optional(),
  })
  .refine((d) => Boolean((d.currentApiKey || d.currentPassword) && (d.newApiKey || d.newPassword)), {
    message: 'Current key and new key are required',
  });

export function createAuthRouter(db: AppDb, config: AppConfig): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: config.loginRateLimitWindowMs,
    max: config.loginRateLimitMax,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.disableRateLimit,
    message: { error: 'Too many login attempts. Please try again later.' },
  });

  router.get('/status', async (req, res) => {
    const initialized = await isPasswordInitialized(db);
    const rawToken = extractSessionToken(req);
    const authenticated = initialized && (await validateSession(db, rawToken));
    const username = authenticated ? await getStoredUsername(db) : null;
    res.json({ initialized, authenticated, username });
  });

  router.post('/setup', async (req, res) => {
    if (await isPasswordInitialized(db)) {
      res.status(409).json({ error: 'Account is already configured' });
      return;
    }

    const parsed = SetupBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' });
      return;
    }

    const secret = (parsed.data.apiKey ?? parsed.data.password ?? '').trim();
    const username = normalizeUsername(parsed.data.username);

    // Store ONLY the one-way Argon2id hash — never store plaintext Gemini key
    await saveCredentials(db, username, hashPassword(secret));
    const session = await createSession(db);
    setSessionCookie(
      res,
      session.token,
      session.expiresAt,
      shouldUseSecureCookie(req, config.cookieSecure),
    );
    res.status(201).json({ ok: true, token: session.token, username });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const [storedHash, storedUsername] = await Promise.all([
      getStoredPasswordHash(db),
      getStoredUsername(db),
    ]);
    if (!storedHash) {
      res.status(409).json({ error: 'Account has not been set up yet' });
      return;
    }

    const parsed = LoginBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
      return;
    }

    const secret = (parsed.data.apiKey ?? parsed.data.password ?? '').trim();
    const incomingUser = normalizeUsername(parsed.data.username);
    const secretOk = verifyPassword(secret, storedHash);
    const userOk = !storedUsername || incomingUser === storedUsername;

    if (!secretOk || !userOk) {
      res.status(401).json({ error: 'Invalid username or Gemini API key' });
      return;
    }

    const session = await createSession(db);
    setSessionCookie(
      res,
      session.token,
      session.expiresAt,
      shouldUseSecureCookie(req, config.cookieSecure),
    );
    res.json({ ok: true, token: session.token, username: storedUsername ?? incomingUser });
  });

  router.post('/logout', async (req, res) => {
    const rawToken = extractSessionToken(req);
    await deleteSession(db, rawToken);
    clearSessionCookie(res, shouldUseSecureCookie(req, config.cookieSecure));
    res.json({ ok: true });
  });

  const handleRotateKey = async (req: Request, res: Response): Promise<void> => {
    const parsed = RotateKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
      return;
    }

    const currentSecret = (parsed.data.currentApiKey ?? parsed.data.currentPassword ?? '').trim();
    const newSecret = (parsed.data.newApiKey ?? parsed.data.newPassword ?? '').trim();

    const storedHash = await getStoredPasswordHash(db);
    if (!storedHash || !verifyPassword(currentSecret, storedHash)) {
      res.status(401).json({ error: 'Current Gemini API key is incorrect' });
      return;
    }

    await savePasswordHash(db, hashPassword(newSecret));
    const rawToken = extractSessionToken(req);
    await deleteOtherSessions(db, rawToken);
    res.json({ ok: true });
  };

  router.post('/rotate-key', requireAuth(db), handleRotateKey);
  router.post('/change-password', requireAuth(db), handleRotateKey);

  return router;
}
