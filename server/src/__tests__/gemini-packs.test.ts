import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';
import type { GeminiTransport } from '../gemini/client.js';
import type { FetchLike } from '../sources/types.js';

const MOCK_SHINOBI_FETCH: FetchLike = async (input) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url === 'https://www.shinobi-japanese.com/japanese-stories') {
    return new Response(
      `<html><body><a href="/japanese-stories/morning-walk"><h3>Morning Walk</h3><span>N3</span></a></body></html>`,
      { status: 200 },
    );
  }
  if (url === 'https://www.shinobi-japanese.com/japanese-stories/morning-walk') {
    return new Response(
      `<html><body><main><p>毎朝公園を散歩することにしています。空気がきれいで気持ちがいいです。</p></main></body></html>`,
      { status: 200 },
    );
  }
  if (url === 'https://yorushika.com/lyrics/') {
    return new Response(
      `<html><body><a href="/lyrics/detail/54/">又三郎</a></body></html>`,
      { status: 200 },
    );
  }
  if (url === 'https://yorushika.com/lyrics/detail/54/?lang=ja') {
    return new Response(
      `<html><body><div class="detail--wrap"><h2>又三郎</h2><div class="lyrics--body">風を待っていたんだ<br />青嵐が吹く</div></div></body></html>`,
      { status: 200 },
    );
  }
  return new Response('Not Found', { status: 404 });
};

describe('Gemini wrapper, NT$ budget gate & Daily Pack generation', () => {
  const instances: AppInstance[] = [];

  async function bootAuthed(options: {
    geminiTransport: GeminiTransport;
    geminiApiKeyEnv?: string;
    fetchImpl?: FetchLike;
  }) {
    const instance = createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appPasswordEnv: 'packs-test-pw',
      geminiApiKeyEnv: options.geminiApiKeyEnv ?? 'AIzaMockKey123456',
      disableRateLimit: true,
      cookieSecure: 'false',
      geminiTransport: options.geminiTransport,
      geminiRetryBaseDelayMs: 0,
      fetchImpl: options.fetchImpl ?? MOCK_SHINOBI_FETCH,
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ password: 'packs-test-pw' });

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

  it('estimates tokens/NT$, generates mixed real+AI pack, logs usage, and supports add-one', async () => {
    let geminiCalls = 0;
    const mockTransport: GeminiTransport = async () => {
      geminiCalls += 1;
      return {
        text: JSON.stringify({
          title: `AI記事 ${geminiCalls}`,
          body: '毎日日本語の記事を読むわけではないが、週末にまとめて読むようにしている。習慣のおかげで少しずつ読めるようになった。',
          category: 'daily-life',
          level: 'N3',
          targetVocab: [
            { word: '習慣', reading: 'しゅうかん', meaning: 'habit; custom' },
            { word: '週末', reading: 'しゅうまつ', meaning: 'weekend' },
          ],
          targetGrammar: ['～わけではない', '～おかげで'],
        }),
        inputTokens: 800,
        outputTokens: 600,
        thinkingTokens: 100,
      };
    };

    const { app, cookies } = await bootAuthed({ geminiTransport: mockTransport });

    // Configure 1 real (Shinobi) + 1 LLM article + 1 favorite artist song (ヨルシカ)
    await request(app)
      .patch('/api/settings')
      .set('Cookie', cookies)
      .send({
        dailyPack: { realCount: 1, llmCount: 1, songCount: 1, vocabCount: 5 },
        sources: {
          yomimaru: false,
          shinobi: true,
          nhkEasy: false,
          customRss: [],
          favoriteArtists: ['ヨルシカ'],
        },
      });

    // Estimate makes zero Gemini calls
    const estRes = await request(app).post('/api/packs/estimate').set('Cookie', cookies).send({});
    expect(estRes.status).toBe(200);
    expect(estRes.body.withinBudget).toBe(true);
    expect(estRes.body.hasApiKey).toBe(true);
    expect(estRes.body.estimatedTokens).toBeGreaterThan(0);
    expect(geminiCalls).toBe(0);

    // Generate today's pack
    const genRes = await request(app)
      .post('/api/packs/generate')
      .set('Cookie', cookies)
      .send({ mode: 'replace', packDate: '2026-12-08' });
    expect(genRes.status).toBe(200);
    expect(genRes.body.pack.articles).toHaveLength(3);
    expect(genRes.body.pack.articles.some((a: { source: string }) => a.source === 'shinobi')).toBe(true);
    expect(genRes.body.pack.articles.some((a: { source: string }) => a.source === 'gemini')).toBe(true);
    expect(genRes.body.pack.articles.some((a: { source: string }) => a.source === 'yorushika')).toBe(true);
    expect(genRes.body.pack.vocab.length).toBeGreaterThan(0);
    expect(geminiCalls).toBe(1);

    // Usage summary reflects the logged call in NT$
    const usageRes = await request(app).get('/api/usage/summary').set('Cookie', cookies);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.todayTokens).toBe(1500);
    expect(usageRes.body.todayCostUsd).toBeGreaterThan(0);

    // GET /api/packs/today returns the stored pack
    const todayRes = await request(app)
      .get('/api/packs/today')
      .query({ date: '2026-12-08' })
      .set('Cookie', cookies);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.pack.articles).toHaveLength(3);

    // Add-one appends another AI article
    const addRes = await request(app)
      .post('/api/packs/generate')
      .set('Cookie', cookies)
      .send({ mode: 'add-one', packDate: '2026-12-08' });
    expect(addRes.status).toBe(200);
    expect(addRes.body.pack.articles).toHaveLength(4);
    expect(geminiCalls).toBe(2);
  });

  it('blocks Gemini calls when monthly NT$ budget cap would be exceeded', async () => {
    let calls = 0;
    const { app, db, cookies } = await bootAuthed({
      geminiTransport: async () => {
        calls += 1;
        return { text: '{}', inputTokens: 100, outputTokens: 100, thinkingTokens: 0 };
      },
    });

    // Set monthly budget cap to NT$10 and insert NT$32 (US$1) of existing spend this month
    await request(app)
      .patch('/api/settings')
      .set('Cookie', cookies)
      .send({
        dailyPack: { realCount: 0, llmCount: 1, songCount: 0, vocabCount: 5 },
        gemini: { monthlyBudgetTwd: 10, usdToTwd: 32 },
      });

    db.prepare(
      `INSERT INTO gemini_usage (created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd)
       VALUES (?, 'chat', 'gemini-3.8-flash', 1000, 1000, 0, 1.0)`,
    ).run(new Date().toISOString());

    const estRes = await request(app).post('/api/packs/estimate').set('Cookie', cookies).send({});
    expect(estRes.body.withinBudget).toBe(false);

    const genRes = await request(app)
      .post('/api/packs/generate')
      .set('Cookie', cookies)
      .send({ mode: 'replace' });
    expect(genRes.status).toBe(402);
    expect(genRes.body.code).toBe('BUDGET_EXCEEDED');
    expect(calls).toBe(0);
  });

  it('retries transient 429 rate-limit errors before succeeding', async () => {
    let attempts = 0;
    const { app, cookies } = await bootAuthed({
      geminiTransport: async () => {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('429 rate limit exceeded') as Error & { status?: number };
          err.status = 429;
          throw err;
        }
        return {
          text: JSON.stringify({
            title: 'リトライ成功記事',
            body: 'リトライのあとに記事が正しく作成されました。',
            category: 'tech',
            level: 'N3',
          }),
          inputTokens: 400,
          outputTokens: 300,
          thinkingTokens: 0,
        };
      },
    });

    await request(app)
      .patch('/api/settings')
      .set('Cookie', cookies)
      .send({ dailyPack: { realCount: 0, llmCount: 1, songCount: 0, vocabCount: 5 } });

    const genRes = await request(app)
      .post('/api/packs/generate')
      .set('Cookie', cookies)
      .send({ mode: 'replace', packDate: '2026-12-09' });

    expect(genRes.status).toBe(200);
    expect(attempts).toBe(2);
    expect(genRes.body.pack.articles[0].title).toBe('リトライ成功記事');
  });
});
