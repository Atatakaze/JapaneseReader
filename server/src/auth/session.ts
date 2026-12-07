import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './password.js';

export const SESSION_COOKIE = 'jr_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PASSWORD_KEY = 'auth_password_hash';

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSession(db: DatabaseSync): { token: string; expiresAt: Date } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  db.prepare(
    'INSERT INTO sessions (id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?)',
  ).run(tokenHash, now.toISOString(), expiresAt.toISOString(), now.toISOString());

  return { token, expiresAt };
}

export function validateSession(db: DatabaseSync, rawToken: string | undefined): boolean {
  if (!rawToken) {
    return false;
  }

  const nowIso = new Date().toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);

  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare('SELECT id, expires_at FROM sessions WHERE id = ?')
    .get(tokenHash) as { id: string; expires_at: string } | undefined;

  if (!row || row.expires_at <= nowIso) {
    return false;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso, tokenHash);
  return true;
}

export function deleteSession(db: DatabaseSync, rawToken: string | undefined): void {
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
}

export function deleteOtherSessions(db: DatabaseSync, keepRawToken: string | undefined): void {
  if (!keepRawToken) {
    db.prepare('DELETE FROM sessions').run();
    return;
  }
  const keepHash = hashSessionToken(keepRawToken);
  db.prepare('DELETE FROM sessions WHERE id != ?').run(keepHash);
}

export function getStoredPasswordHash(db: DatabaseSync): string | null {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(PASSWORD_KEY) as { value: string } | undefined;
  return row ? row.value : null;
}

export function isPasswordInitialized(db: DatabaseSync): boolean {
  return getStoredPasswordHash(db) !== null;
}

export function savePasswordHash(db: DatabaseSync, hash: string): void {
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(PASSWORD_KEY, hash, nowIso);
}

export function initPasswordFromEnv(db: DatabaseSync, appPasswordEnv: string): void {
  const trimmed = appPasswordEnv.trim();
  if (!trimmed || isPasswordInitialized(db)) {
    return;
  }
  savePasswordHash(db, hashPassword(trimmed));
}
