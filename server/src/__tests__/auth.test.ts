import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';

describe('Auth endpoints, Bearer tokens, CORS & Keychain credentials', () => {
  const instances: AppInstance[] = [];

  async function boot(overrides: Parameters<typeof createApp>[0] = {}): Promise<AppInstance> {
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      disableRateLimit: true,
      cookieSecure: 'false',
      ...overrides,
    });
    instances.push(instance);
    return instance;
  }

  afterEach(() => {
    while (instances.length > 0) {
      const inst = instances.pop();
      inst?.dictCtx.close();
      inst?.db.close();
    }
  });

  it('starts uninitialized, blocks protected routes, and sets Bearer token + cookie on setup without storing plaintext Gemini key', async () => {
    const { app, db } = await boot();

    const statusBefore = await request(app).get('/api/auth/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body).toEqual({
      initialized: false,
      authenticated: false,
      username: null,
    });

    expect((await request(app).get('/api/settings')).status).toBe(401);
    expect((await request(app).get('/api/usage/summary')).status).toBe(401);

    const apiKey = 'AIzaSyUserKeychainSecret123';
    const setupRes = await request(app)
      .post('/api/auth/setup')
      .send({ username: 'Mikuro', apiKey });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.ok).toBe(true);
    expect(setupRes.body.username).toBe('mikuro');
    expect(typeof setupRes.body.token).toBe('string');

    // Plaintext Gemini key must NEVER be stored in settings DB
    const rows = await db.queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    expect(JSON.stringify(rows)).not.toContain(apiKey);

    // Bearer token auth (iPhone Safari cross-origin path)
    const token = setupRes.body.token as string;
    const statusAfter = await request(app)
      .get('/api/auth/status')
      .set('Authorization', `Bearer ${token}`);
    expect(statusAfter.status).toBe(200);
    expect(statusAfter.body).toEqual({
      initialized: true,
      authenticated: true,
      username: 'mikuro',
    });

    const authedSettings = await request(app)
      .get('/api/settings')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Gemini-Key', apiKey);
    expect(authedSettings.status).toBe(200);
    expect(authedSettings.body.gemini.hasApiKey).toBe(true);
    expect(authedSettings.body.gemini.apiKeySource).toBe('session');
    expect(authedSettings.body.gemini.apiKeyPreview).toBe('AIza...t123');
    expect(JSON.stringify(authedSettings.body)).not.toContain(apiKey);

    // Duplicate setup rejected
    const duplicateSetup = await request(app)
      .post('/api/auth/setup')
      .send({ username: 'other', apiKey: 'AIzaSyAnotherKey9999' });
    expect(duplicateSetup.status).toBe(409);
  });

  it('verifies username + apiKey on login, rejects wrong username or key, and clears Bearer session on logout', async () => {
    const { app } = await boot({
      appUsernameEnv: 'mikuro',
      appPasswordEnv: 'initial-secret-pw',
    });

    expect((await request(app).get('/api/auth/status')).body).toEqual({
      initialized: true,
      authenticated: false,
      username: null,
    });

    // Wrong key
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ username: 'mikuro', apiKey: 'wrong-password' })
      ).status,
    ).toBe(401);

    // Wrong username
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ username: 'stranger', apiKey: 'initial-secret-pw' })
      ).status,
    ).toBe(401);

    // Valid username (case-insensitive) + key
    const goodLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'MIKURO', apiKey: 'initial-secret-pw' });
    expect(goodLogin.status).toBe(200);
    const token = goodLogin.body.token as string;

    expect(
      (await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`)).status,
    ).toBe(200);

    // Logout revokes Bearer token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    expect(
      (await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`)).status,
    ).toBe(401);
  });

  it('rate-limits repeated failed login attempts', async () => {
    const { app } = await boot({
      appUsernameEnv: 'mikuro',
      appPasswordEnv: 'secret-pass-999',
      disableRateLimit: false,
      loginRateLimitMax: 5,
      loginRateLimitWindowMs: 60_000,
    });

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mikuro', apiKey: 'wrong' });
      expect(res.status).toBe(401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ username: 'mikuro', apiKey: 'wrong' });
    expect(blocked.status).toBe(429);
  });

  it('rotates Gemini API key hash and invalidates other sessions', async () => {
    const { app } = await boot({
      appUsernameEnv: 'mikuro',
      appPasswordEnv: 'old-key-123456',
    });

    const session1 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'mikuro', apiKey: 'old-key-123456' });
    const session2 = await request(app)
      .post('/api/auth/login')
      .send({ username: 'mikuro', apiKey: 'old-key-123456' });

    const token1 = session1.body.token as string;
    const token2 = session2.body.token as string;

    expect(
      (
        await request(app)
          .post('/api/auth/rotate-key')
          .set('Authorization', `Bearer ${token1}`)
          .send({ currentApiKey: 'nope', newApiKey: 'new-key-987654' })
      ).status,
    ).toBe(401);

    const rotateRes = await request(app)
      .post('/api/auth/rotate-key')
      .set('Authorization', `Bearer ${token1}`)
      .send({ currentApiKey: 'old-key-123456', newApiKey: 'new-key-987654' });
    expect(rotateRes.status).toBe(200);

    // Current session stays valid; other session revoked
    expect(
      (await request(app).get('/api/settings').set('Authorization', `Bearer ${token1}`)).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/settings').set('Authorization', `Bearer ${token2}`)).status,
    ).toBe(401);

    // Old key rejected, new key accepted
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ username: 'mikuro', apiKey: 'old-key-123456' })
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ username: 'mikuro', apiKey: 'new-key-987654' })
      ).status,
    ).toBe(200);
  });

  it('enforces CORS allowed origins including X-Gemini-Key and Authorization preflight headers', async () => {
    const { app } = await boot({
      allowedOrigins: ['https://mikuro.github.io'],
    });

    const allowedPreflight = await request(app)
      .options('/api/packs/generate')
      .set('Origin', 'https://mikuro.github.io');
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe(
      'https://mikuro.github.io',
    );
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('X-Gemini-Key');
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('Authorization');

    const blockedPreflight = await request(app)
      .options('/api/packs/generate')
      .set('Origin', 'https://evil.example.com');
    expect(blockedPreflight.status).toBe(403);
    expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('clears credentials and sessions on RESET_AUTH=true while preserving articles', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-reset-auth-'));
    const dbPath = path.join(tmpDir, 'app.db');
    let first: AppInstance | null = null;
    try {
      first = await createApp({
        dbPath,
        dictDbPath: ':memory:',
        disableRateLimit: true,
        cookieSecure: 'false',
      });

      const setupRes = await request(first.app)
        .post('/api/auth/setup')
        .send({ username: 'mikuro', apiKey: 'AIzaSyInitialKey1234' });
      expect(setupRes.status).toBe(201);
      const token = setupRes.body.token as string;

      await first.db.run(
        `INSERT INTO articles (title, body, source, is_ai_generated, category, level, created_at)
         VALUES ('Preserved Story', '今日はいい天気です。', 'llm', 1, 'daily-life', 'N3', '2026-01-01T00:00:00Z')`,
      );

      first.dictCtx.close();
      first.db.close();
      first = null;

      const second = await boot({ dbPath, resetAuth: true });

      const status = await request(second.app).get('/api/auth/status');
      expect(status.status).toBe(200);
      expect(status.body).toEqual({
        initialized: false,
        authenticated: false,
        username: null,
      });

      // Previous Bearer session token was purged
      expect(
        (await request(second.app).get('/api/settings').set('Authorization', `Bearer ${token}`))
          .status,
      ).toBe(401);

      // User's articles remain intact
      const articles = await second.db.queryAll<{ title: string }>(
        'SELECT title FROM articles',
      );
      expect(articles).toEqual([{ title: 'Preserved Story' }]);
    } finally {
      if (first) {
        first.dictCtx.close();
        first.db.close();
      }
      // Ensure open handles on dbPath are closed before removing temp dir
      while (instances.length > 0) {
        const inst = instances.pop();
        inst?.dictCtx.close();
        inst?.db.close();
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
