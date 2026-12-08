import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';

describe('Auth endpoints & session protection', () => {
  const instances: AppInstance[] = [];

  function boot(overrides: Parameters<typeof createApp>[0] = {}): AppInstance {
    const instance = createApp({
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

  it('starts uninitialized, blocks protected routes, and sets session on setup', async () => {
    const { app } = boot();

    const statusBefore = await request(app).get('/api/auth/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body).toEqual({ initialized: false, authenticated: false });

    const unauthSettings = await request(app).get('/api/settings');
    expect(unauthSettings.status).toBe(401);

    const unauthUsage = await request(app).get('/api/usage/summary');
    expect(unauthUsage.status).toBe(401);

    const setupRes = await request(app)
      .post('/api/auth/setup')
      .send({ password: 'strong-password-123' });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body).toEqual({ ok: true });
    const cookies = setupRes.headers['set-cookie'];
    expect(cookies).toBeDefined();

    const statusAfter = await request(app).get('/api/auth/status').set('Cookie', cookies);
    expect(statusAfter.status).toBe(200);
    expect(statusAfter.body).toEqual({ initialized: true, authenticated: true });

    const authedSettings = await request(app).get('/api/settings').set('Cookie', cookies);
    expect(authedSettings.status).toBe(200);

    const duplicateSetup = await request(app)
      .post('/api/auth/setup')
      .send({ password: 'another-password-123' });
    expect(duplicateSetup.status).toBe(409);
  });

  it('supports login, logout, and rejects wrong password', async () => {
    const { app } = boot({ appPasswordEnv: 'initial-secret-pw' });

    const status = await request(app).get('/api/auth/status');
    expect(status.body).toEqual({ initialized: true, authenticated: false });

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ password: 'wrong-password' });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app)
      .post('/api/auth/login')
      .send({ password: 'initial-secret-pw' });
    expect(goodLogin.status).toBe(200);
    const cookies = goodLogin.headers['set-cookie'];

    const okSettings = await request(app).get('/api/settings').set('Cookie', cookies);
    expect(okSettings.status).toBe(200);

    const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', cookies);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await request(app).get('/api/settings').set('Cookie', cookies);
    expect(afterLogout.status).toBe(401);
  });

  it('rate-limits repeated failed login attempts', async () => {
    const { app } = boot({
      appPasswordEnv: 'secret-pass-999',
      disableRateLimit: false,
      loginRateLimitMax: 5,
      loginRateLimitWindowMs: 60_000,
    });

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post('/api/auth/login').send({ password: 'wrong' });
      expect(res.status).toBe(401);
    }

    const blocked = await request(app).post('/api/auth/login').send({ password: 'wrong' });
    expect(blocked.status).toBe(429);
  });

  it('changes password and invalidates other sessions', async () => {
    const { app } = boot({ appPasswordEnv: 'old-password-123' });

    const session1 = await request(app)
      .post('/api/auth/login')
      .send({ password: 'old-password-123' });
    const session2 = await request(app)
      .post('/api/auth/login')
      .send({ password: 'old-password-123' });

    const cookies1 = session1.headers['set-cookie'];
    const cookies2 = session2.headers['set-cookie'];

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', cookies1)
      .send({ currentPassword: 'nope', newPassword: 'new-password-456' });
    expect(wrongCurrent.status).toBe(401);

    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', cookies1)
      .send({ currentPassword: 'old-password-123', newPassword: 'new-password-456' });
    expect(changeRes.status).toBe(200);

    // Current session stays valid; other session is revoked
    expect((await request(app).get('/api/settings').set('Cookie', cookies1)).status).toBe(200);
    expect((await request(app).get('/api/settings').set('Cookie', cookies2)).status).toBe(401);

    // Old password rejected, new password accepted
    expect(
      (await request(app).post('/api/auth/login').send({ password: 'old-password-123' })).status,
    ).toBe(401);
    expect(
      (await request(app).post('/api/auth/login').send({ password: 'new-password-456' })).status,
    ).toBe(200);
  });
});
