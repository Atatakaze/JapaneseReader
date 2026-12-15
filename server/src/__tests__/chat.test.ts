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

  it('handles stateless Japanese conversation practice with X-Gemini-Key, active JLPT level, coaching notes, and usage logging', async () => {
    let capturedApiKey = '';
    let capturedSystem = '';
    let capturedInput = '';
    let callCount = 0;

    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'practice-test-pw',
      geminiApiKeyEnv: '',
      disableRateLimit: true,
      cookieSecure: 'false',
      geminiTransport: async (params) => {
        callCount += 1;
        capturedApiKey = params.apiKey;
        capturedSystem = params.systemInstruction ?? '';
        capturedInput = params.input;
        if (callCount === 1) {
          return {
            text: JSON.stringify({
              reply: 'いいですね！どんな映画を見ましたか？',
              coaching: 'Use 「映画を見ました」 instead of 「映画を見ります」.',
            }),
            inputTokens: 320,
            outputTokens: 90,
            thinkingTokens: 0,
          };
        }
        return {
          text: JSON.stringify({
            reply: 'ジブリ映画は音楽も素敵ですよね！一番好きな作品は何ですか？',
            coaching: '',
          }),
          inputTokens: 410,
          outputTokens: 85,
          thinkingTokens: 0,
        };
      },
    });
    instances.push(instance);

    // Requires auth
    expect(
      (await request(instance.app).post('/api/practice-chat').send({ message: 'こんにちは' }))
        .status,
    ).toBe(401);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'practice-test-pw' });
    const token = loginRes.body.token as string;
    const sessionKey = 'AIzaPracticeSessionKey999';

    // Switch active level to N2
    await request(instance.app)
      .patch('/api/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ level: 'N2' });

    // Reject blank message
    expect(
      (
        await request(instance.app)
          .post('/api/practice-chat')
          .set('Authorization', `Bearer ${token}`)
          .set('X-Gemini-Key', sessionKey)
          .send({ message: '   ' })
      ).status,
    ).toBe(400);

    // Turn 1: with coaching note
    const turn1 = await request(instance.app)
      .post('/api/practice-chat')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Gemini-Key', sessionKey)
      .send({
        message: '昨日、映画を見ります。',
        history: [{ role: 'assistant', content: '週末は何をしましたか？' }],
      });

    expect(turn1.status).toBe(200);
    expect(turn1.body).toEqual({
      reply: 'いいですね！どんな映画を見ましたか？',
      coaching: 'Use 「映画を見ました」 instead of 「映画を見ります」.',
      level: 'N2',
    });
    expect(capturedApiKey).toBe(sessionKey);
    expect(capturedSystem).toContain('N2');
    expect(capturedInput).toContain('週末は何をしましたか？');

    // Turn 2: empty coaching normalized to null
    const turn2 = await request(instance.app)
      .post('/api/practice-chat')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Gemini-Key', sessionKey)
      .send({
        message: 'ジブリの映画を見ました。',
        history: [
          { role: 'user', content: '昨日、映画を見ります。' },
          { role: 'assistant', content: 'いいですね！どんな映画を見ましたか？' },
        ],
      });

    expect(turn2.status).toBe(200);
    expect(turn2.body.coaching).toBeNull();

    // Scratchpad stays stateless (zero rows in chat_messages), usage logged as practice_chat
    const chatRows = await instance.db.queryAll('SELECT * FROM chat_messages');
    expect(chatRows).toHaveLength(0);

    const usageRows = await instance.db.queryAll<{ purpose: string }>(
      "SELECT purpose FROM gemini_usage WHERE purpose = 'practice_chat'",
    );
    expect(usageRows).toHaveLength(2);
  });

  it('blocks practice chat when monthly NT$ budget cap would be exceeded', async () => {
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'budget-test-pw',
      geminiApiKeyEnv: 'AIzaBudgetKey',
      disableRateLimit: true,
      cookieSecure: 'false',
      geminiTransport: async () => ({
        text: JSON.stringify({ reply: 'こんにちは！', coaching: '' }),
        inputTokens: 100,
        outputTokens: 50,
        thinkingTokens: 0,
      }),
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'budget-test-pw' });
    const token = loginRes.body.token as string;

    await request(instance.app)
      .patch('/api/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ gemini: { monthlyBudgetTwd: 1 } });

    await instance.db.run(
      `INSERT INTO gemini_usage (created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd)
       VALUES (?, 'practice_chat', 'gemini-3.8-flash', 1000, 1000, 0, 1.0)`,
      [new Date().toISOString()],
    );

    const blocked = await request(instance.app)
      .post('/api/practice-chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ message: 'こんにちは' });

    expect(blocked.status).toBe(402);
    expect(blocked.body.code).toBe('BUDGET_EXCEEDED');
  });
});
