import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
  shouldUseSecureCookie,
} from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  SESSION_COOKIE,
  createSession,
  deleteOtherSessions,
  deleteSession,
  getStoredPasswordHash,
  isPasswordInitialized,
  savePasswordHash,
  validateSession,
} from '../auth/session.js';

const PasswordBodySchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

const LoginBodySchema = z.object({
  password: z.string().min(1, 'Password is required').max(200),
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

export function createAuthRouter(db: DatabaseSync, config: AppConfig): Router {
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

  router.get('/status', (req, res) => {
    const initialized = isPasswordInitialized(db);
    const rawToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const authenticated = initialized && validateSession(db, rawToken);
    res.json({ initialized, authenticated });
  });

  router.post('/setup', (req, res) => {
    if (isPasswordInitialized(db)) {
      res.status(409).json({ error: 'Password is already configured' });
      return;
    }

    const parsed = PasswordBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password' });
      return;
    }

    savePasswordHash(db, hashPassword(parsed.data.password));
    const session = createSession(db);
    setSessionCookie(
      res,
      session.token,
      session.expiresAt,
      shouldUseSecureCookie(req, config.cookieSecure),
    );
    res.status(201).json({ ok: true });
  });

  router.post('/login', loginLimiter, (req, res) => {
    const storedHash = getStoredPasswordHash(db);
    if (!storedHash) {
      res.status(409).json({ error: 'Password has not been set up yet' });
      return;
    }

    const parsed = LoginBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
      return;
    }

    if (!verifyPassword(parsed.data.password, storedHash)) {
      res.status(401).json({ error: 'Invalid password' });
      return;
    }

    const session = createSession(db);
    setSessionCookie(
      res,
      session.token,
      session.expiresAt,
      shouldUseSecureCookie(req, config.cookieSecure),
    );
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    const rawToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
    deleteSession(db, rawToken);
    clearSessionCookie(res, shouldUseSecureCookie(req, config.cookieSecure));
    res.json({ ok: true });
  });

  router.post('/change-password', requireAuth(db), (req, res) => {
    const parsed = ChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
      return;
    }

    const storedHash = getStoredPasswordHash(db);
    if (!storedHash || !verifyPassword(parsed.data.currentPassword, storedHash)) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }

    savePasswordHash(db, hashPassword(parsed.data.newPassword));
    const rawToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
    deleteOtherSessions(db, rawToken);
    res.json({ ok: true });
  });

  return router;
}
