import crypto from 'node:crypto';
import type { AppDb } from '../db/app-db.js';
import { hashPassword } from './password.js';

export const SESSION_COOKIE = 'jr_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PASSWORD_KEY = 'auth_password_hash';
const USERNAME_KEY = 'auth_username';

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createSession(db: AppDb): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  await db.run(
    'INSERT INTO sessions (id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?)',
    [tokenHash, now.toISOString(), expiresAt.toISOString(), now.toISOString()],
  );

  return { token, expiresAt };
}

export async function validateSession(
  db: AppDb,
  rawToken: string | undefined,
): Promise<boolean> {
  if (!rawToken) {
    return false;
  }

  const nowIso = new Date().toISOString();
  const tokenHash = hashSessionToken(rawToken);
  const row = await db.queryOne<{ id: string; expires_at: string }>(
    'SELECT id, expires_at FROM sessions WHERE id = ?',
    [tokenHash],
  );

  if (!row || row.expires_at <= nowIso) {
    if (row) {
      await db.run('DELETE FROM sessions WHERE id = ?', [tokenHash]);
    }
    return false;
  }

  await db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [nowIso, tokenHash]);
  return true;
}

export async function deleteSession(
  db: AppDb,
  rawToken: string | undefined,
): Promise<void> {
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  await db.run('DELETE FROM sessions WHERE id = ?', [tokenHash]);
}

export async function deleteOtherSessions(
  db: AppDb,
  keepRawToken: string | undefined,
): Promise<void> {
  if (!keepRawToken) {
    await db.run('DELETE FROM sessions');
    return;
  }
  const keepHash = hashSessionToken(keepRawToken);
  await db.run('DELETE FROM sessions WHERE id != ?', [keepHash]);
}

export async function getStoredPasswordHash(db: AppDb): Promise<string | null> {
  const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    PASSWORD_KEY,
  ]);
  return row ? row.value : null;
}

export async function getStoredUsername(db: AppDb): Promise<string | null> {
  const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    USERNAME_KEY,
  ]);
  return row ? row.value : null;
}

export async function isPasswordInitialized(db: AppDb): Promise<boolean> {
  return (await getStoredPasswordHash(db)) !== null;
}

export async function saveCredentials(
  db: AppDb,
  username: string,
  secretHash: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const normalized = normalizeUsername(username);
  await db.batch([
    {
      sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [USERNAME_KEY, normalized, nowIso],
    },
    {
      sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [PASSWORD_KEY, secretHash, nowIso],
    },
  ]);
}

export async function savePasswordHash(db: AppDb, hash: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [PASSWORD_KEY, hash, nowIso],
  );
}

export async function resetAuthIfRequested(db: AppDb, resetAuth: boolean): Promise<void> {
  if (!resetAuth) {
    return;
  }
  await db.batch([
    { sql: 'DELETE FROM settings WHERE key IN (?, ?)', args: [USERNAME_KEY, PASSWORD_KEY] },
    { sql: 'DELETE FROM sessions' },
  ]);
}

export async function initCredentialsFromEnv(
  db: AppDb,
  appUsernameEnv: string,
  appPasswordEnv: string,
): Promise<void> {
  const trimmedSecret = appPasswordEnv.trim();
  if (!trimmedSecret || (await isPasswordInitialized(db))) {
    return;
  }
  const username = appUsernameEnv.trim() || 'reader';
  await saveCredentials(db, username, hashPassword(trimmedSecret));
}
