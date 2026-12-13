import type { NextFunction, Request, Response } from 'express';
import type { CookieSecureMode } from '../config.js';
import type { AppDb } from '../db/app-db.js';
import { SESSION_COOKIE, validateSession } from './session.js';

export const GEMINI_KEY_HEADER = 'x-gemini-key';

export function extractSessionToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return token;
    }
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
  return cookieToken || undefined;
}

export function extractRequestGeminiKey(req: Request): string | undefined {
  const raw = req.header(GEMINI_KEY_HEADER);
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

export function shouldUseSecureCookie(req: Request, mode: CookieSecureMode): boolean {
  if (mode === 'true') {
    return true;
  }
  if (mode === 'false') {
    return false;
  }
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    expires: expiresAt,
    path: '/',
  });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}

export function requireAuth(db: AppDb) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawToken = extractSessionToken(req);
    if (!(await validateSession(db, rawToken))) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}
