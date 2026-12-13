import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';

describe('Article Chat Tutor & Dictionary Explain API', () => {
  const instances: AppInstance[] = [];

  afterEach(() => {
    while (instances.length > 0) {
      const inst = instances.pop();
      inst?.dictCtx.close();
      inst?.db.close();
    }
  });

  it('persists article chat turns, streams SSE deltas, logs usage, and clears history', async () => {
    let lastPrompt = '';
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'chat-test-pw',
      geminiApiKeyEnv: 'AIzaMockChatKey123',
      disableRateLimit: true,
      cookieSecure: 'false',
      geminiTransport: async (params) => {
        lastPrompt = params.input;
        return {
          text: '「わけではない」 means "it does not necessarily mean that".',
          inputTokens: 500,
          outputTokens: 120,
          thinkingTokens: 0,
        };
      },
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'chat-test-pw' });
    const cookies = loginRes.headers['set-cookie'] as string[];

    const artRes = await request(instance.app)
      .post('/api/articles')
      .set('Cookie', cookies)
      .send({
        title: 'チャットテスト記事',
        body: '甘いものが嫌いなわけではないが、毎日は食べない。',
        level: 'N3',
      });
    const articleId = artRes.body.id as number;

    // SSE streaming turn with attached sentence
    const sseRes = await request(instance.app)
      .post(`/api/articles/${articleId}/chat`)
      .set('Cookie', cookies)
      .set('Accept', 'text/event-stream')
      .send({
        message: 'Explain this sentence',
        attachedSentence: '甘いものが嫌いなわけではない',
      });

    expect(sseRes.status).toBe(200);
    expect(sseRes.text).toContain('event: delta');
    expect(sseRes.text).toContain('event: done');
    expect(lastPrompt).toContain('甘いものが嫌いなわけではない');

    // History persisted
    const histRes = await request(instance.app)
      .get(`/api/articles/${articleId}/chat`)
      .set('Cookie', cookies);
    expect(histRes.status).toBe(200);
    expect(histRes.body.messages).toHaveLength(2);
    expect(histRes.body.messages[0].role).toBe('user');
    expect(histRes.body.messages[1].role).toBe('assistant');

    // Clear history
    const clearRes = await request(instance.app)
      .delete(`/api/articles/${articleId}/chat`)
      .set('Cookie', cookies);
    expect(clearRes.status).toBe(200);

    const afterClear = await request(instance.app)
      .get(`/api/articles/${articleId}/chat`)
      .set('Cookie', cookies);
    expect(afterClear.body.messages).toHaveLength(0);
  });

  it('caches grammar explanations in grammar_points after the first Gemini call', async () => {
    let calls = 0;
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'explain-test-pw',
      geminiApiKeyEnv: 'AIzaMockExplainKey',
      disableRateLimit: true,
      cookieSecure: 'false',
      geminiTransport: async () => {
        calls += 1;
        return {
          text: 'Detailed nuance for ～わけではない.',
          inputTokens: 200,
          outputTokens: 150,
          thinkingTokens: 0,
        };
      },
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'explain-test-pw' });
    const cookies = loginRes.headers['set-cookie'] as string[];

    const first = await request(instance.app)
      .post('/api/dict/explain')
      .set('Cookie', cookies)
      .send({ kind: 'grammar', term: '～わけではない', id: 'n3-wake-de-wa-nai' });
    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(calls).toBe(1);

    const second = await request(instance.app)
      .post('/api/dict/explain')
      .set('Cookie', cookies)
      .send({ kind: 'grammar', term: '～わけではない', id: 'n3-wake-de-wa-nai' });
    expect(second.status).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(second.body.explanation).toContain('Detailed nuance');
    expect(calls).toBe(1);
  });
});
