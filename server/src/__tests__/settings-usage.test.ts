import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';

describe('Settings & NT$ usage summary', () => {
  const instances: AppInstance[] = [];

  async function bootAuthed(overrides: Parameters<typeof createApp>[0] = {}) {
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'test-password-123',
      disableRateLimit: true,
      cookieSecure: 'false',
      ...overrides,
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'test-password-123' });

    return {
      ...instance,
      cookies: loginRes.headers['set-cookie'] as string[],
    };
  }

  afterEach(() => {
    while (instances.length > 0) {
      const inst = instances.pop();
      inst?.dictCtx.close();
      inst?.db.close();
    }
  });

  it('returns default N3 + NT$ settings and masks env API key', async () => {
    const { app, cookies } = await bootAuthed({ geminiApiKeyEnv: 'AIzaSyEnvSecretKey9876' });

    const res = await request(app).get('/api/settings').set('Cookie', cookies);
    expect(res.status).toBe(200);
    expect(res.body.level).toBe('N3');
    expect(res.body.explanationLanguage).toBe('en');
    expect(res.body.dailyPack).toEqual({
      realCount: 2,
      llmCount: 2,
      songCount: 1,
      vocabCount: 10,
    });
    expect(res.body.sources.favoriteArtists).toEqual(['ヨルシカ']);
    expect(res.body.gemini.model).toBe('gemini-3.8-flash');
    expect(res.body.gemini.usdToTwd).toBe(32);
    expect(res.body.gemini.startingCreditTwd).toBe(320);
    expect(res.body.gemini.monthlyBudgetTwd).toBe(100);
    expect(res.body.gemini.hasApiKey).toBe(true);
    expect(res.body.gemini.apiKeySource).toBe('env');
    expect(res.body.gemini.apiKeyPreview).toBe('AIza...9876');
    expect(JSON.stringify(res.body)).not.toContain('AIzaSyEnvSecretKey9876');
  });

  it('persists settings updates, stores custom API key without leaking it, and validates input', async () => {
    const { app, cookies } = await bootAuthed();

    const updateRes = await request(app)
      .put('/api/settings')
      .set('Cookie', cookies)
      .send({
        level: 'N2',
        categories: ['news', 'science'],
        dailyPack: { realCount: 3, llmCount: 1, songCount: 2, vocabCount: 15 },
        sources: {
          yomimaru: true,
          shinobi: false,
          nhkEasy: true,
          customRss: [
            {
              id: 'rss-1',
              name: 'Tech Blog JP',
              url: 'https://example.com/feed.xml',
              category: 'tech',
              enabled: true,
            },
          ],
          favoriteArtists: ['ヨルシカ', 'YOASOBI'],
        },
        gemini: {
          apiKey: 'AIzaSySavedKeySecret1234',
          usdToTwd: 32.5,
          startingCreditTwd: 500,
          monthlyBudgetTwd: 150,
        },
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.level).toBe('N2');
    expect(updateRes.body.gemini.hasApiKey).toBe(true);
    expect(updateRes.body.gemini.apiKeySource).toBe('settings');
    expect(updateRes.body.gemini.apiKeyPreview).toBe('AIza...1234');
    expect(JSON.stringify(updateRes.body)).not.toContain('AIzaSySavedKeySecret1234');

    const readRes = await request(app).get('/api/settings').set('Cookie', cookies);
    expect(readRes.status).toBe(200);
    expect(readRes.body.level).toBe('N2');
    expect(readRes.body.gemini.usdToTwd).toBe(32.5);
    expect(readRes.body.sources.customRss).toHaveLength(1);

    const invalidRes = await request(app)
      .patch('/api/settings')
      .set('Cookie', cookies)
      .send({ gemini: { usdToTwd: -5 } });
    expect(invalidRes.status).toBe(400);
  });

  it('aggregates gemini_usage for today & month and converts USD to NT$', async () => {
    const { app, db, cookies } = await bootAuthed();

    const now = new Date();
    const todayIso = now.toISOString();
    const yesterdayDate = new Date(now.getTime() - 86_400_000);
    // Use an earlier day in the same UTC month if possible, or same month string
    const sameMonthOtherDay =
      now.getUTCDate() > 1
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 12, 0, 0)).toISOString()
        : todayIso;

    await db.run(
      `INSERT INTO gemini_usage (created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [todayIso, 'generate_article', 'gemini-3.8-flash', 2000, 1000, 500, 0.02],
    );

    if (now.getUTCDate() > 1) {
      await db.run(
        `INSERT INTO gemini_usage (created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [sameMonthOtherDay, 'chat', 'gemini-3.8-flash', 1000, 500, 0, 0.03],
      );
    }

    // Prior month row should be excluded
    const prevMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12, 0, 0),
    ).toISOString();
    await db.run(
      `INSERT INTO gemini_usage (created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [prevMonth, 'chat', 'gemini-3.8-flash', 9999, 9999, 0, 5.0],
    );

    // unused variable guard
    void yesterdayDate;

    const res = await request(app).get('/api/usage/summary').set('Cookie', cookies);
    expect(res.status).toBe(200);

    const expectedTodayTokens = 3500;
    const expectedTodayUsd = 0.02;
    const expectedMonthTokens = now.getUTCDate() > 1 ? 5000 : 3500;
    const expectedMonthUsd = now.getUTCDate() > 1 ? 0.05 : 0.02;
    const expectedTodayTwd = Math.round(expectedTodayUsd * 32 * 100) / 100;
    const expectedMonthTwd = Math.round(expectedMonthUsd * 32 * 100) / 100;

    expect(res.body.todayTokens).toBe(expectedTodayTokens);
    expect(res.body.todayCostUsd).toBeCloseTo(expectedTodayUsd, 6);
    expect(res.body.todayCostTwd).toBe(expectedTodayTwd);
    expect(res.body.monthTokens).toBe(expectedMonthTokens);
    expect(res.body.monthCostUsd).toBeCloseTo(expectedMonthUsd, 6);
    expect(res.body.monthCostTwd).toBe(expectedMonthTwd);
    expect(res.body.usdToTwd).toBe(32);
    expect(res.body.monthlyBudgetTwd).toBe(100);
    expect(res.body.startingCreditTwd).toBe(320);
    expect(res.body.estimatedRemainingCreditTwd).toBe(Math.round((320 - expectedMonthTwd) * 100) / 100);
    expect(res.body.spendUrl).toBe('https://aistudio.google.com/spend');
  });
});
