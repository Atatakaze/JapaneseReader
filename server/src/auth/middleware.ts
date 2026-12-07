import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { CookieSecureMode } from '../config.js';
import { SESSION_COOKIE, validateSession } from './session.js';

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

export function requireAuth(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!validateSession(db, rawToken)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}
