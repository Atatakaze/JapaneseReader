import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';
import { importJmdictEntries, type JmdictSimplifiedWord } from '../dict/importer.js';

const SAMPLE_WORDS: JmdictSimplifiedWord[] = [
  {
    id: '1358280',
    kanji: [{ common: true, text: '食べる' }],
    kana: [{ common: true, text: 'たべる' }],
    sense: [{ partOfSpeech: ['v1'], gloss: [{ lang: 'eng', text: 'to eat' }] }],
  },
  {
    id: '1221470',
    kanji: [{ common: true, text: '記事' }],
    kana: [{ common: true, text: 'きじ' }],
    sense: [{ partOfSpeech: ['n'], gloss: [{ lang: 'eng', text: 'article' }] }],
  },
];

describe('Articles, Reader lookup & Saved Words API', () => {
  const instances: AppInstance[] = [];

  async function bootAuthed() {
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'reader-test-pw',
      disableRateLimit: true,
      cookieSecure: 'false',
    });
    instances.push(instance);
    importJmdictEntries(instance.dictCtx.db, SAMPLE_WORDS);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'reader-test-pw' });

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

  it('creates, tokenizes, detects grammar, links dict entries, and updates read status', async () => {
    const { app, cookies } = await bootAuthed();

    const createRes = await request(app)
      .post('/api/articles')
      .set('Cookie', cookies)
      .send({
        title: 'テスト記事',
        body: '甘いものが嫌いなわけではないが、毎日記事を読みます。',
        level: 'N3',
        category: 'daily-life',
        source: 'manual',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.id).toBeGreaterThan(0);
    expect(createRes.body.tokens.length).toBeGreaterThan(5);
    expect(createRes.body.grammar.some((g: { grammarPointId: string }) => g.grammarPointId === 'n3-wake-de-wa-nai')).toBe(true);

    const kijiToken = createRes.body.tokens.find((t: { surface: string }) => t.surface === '記事');
    expect(kijiToken?.dictEntryId).toBe('1221470');

    // Grammar detail now includes this article as an example
    const gmDetail = await request(app)
      .get('/api/dict/grammar/n3-wake-de-wa-nai')
      .set('Cookie', cookies);
    expect(gmDetail.status).toBe(200);
    expect(gmDetail.body.examples.length).toBe(1);
    expect(gmDetail.body.examples[0].articleTitle).toBe('テスト記事');

    // Lookup endpoint resolves word + URLs
    const lookup = await request(app)
      .get('/api/dict/lookup')
      .query({ term: '食べる', reading: 'たべる' })
      .set('Cookie', cookies);
    expect(lookup.status).toBe(200);
    expect(lookup.body.entry?.id).toBe('1358280');

    // Mark as read & filter list
    const readRes = await request(app)
      .patch(`/api/articles/${createRes.body.id}/read`)
      .set('Cookie', cookies)
      .send({ isRead: true });
    expect(readRes.status).toBe(200);

    const listRead = await request(app)
      .get('/api/articles')
      .query({ isRead: 'true', level: 'N3' })
      .set('Cookie', cookies);
    expect(listRead.status).toBe(200);
    expect(listRead.body.articles).toHaveLength(1);
    expect(listRead.body.articles[0].isRead).toBe(true);
  });

  it('saves, deduplicates, exports CSV, and deletes saved words', async () => {
    const { app, cookies } = await bootAuthed();

    const save1 = await request(app)
      .post('/api/saved-words')
      .set('Cookie', cookies)
      .send({
        dictEntryId: '1221470',
        headword: '記事',
        reading: 'きじ',
        meaning: 'article, news story',
        jlptLevel: 'N3',
        contextSentence: '毎日記事を読みます。',
      });
    expect(save1.status).toBe(201);

    // Upsert duplicate headword + reading updates meaning without creating 2nd row
    const save2 = await request(app)
      .post('/api/saved-words')
      .set('Cookie', cookies)
      .send({
        headword: '記事',
        reading: 'きじ',
        meaning: 'article; report',
      });
    expect(save2.status).toBe(201);
    expect(save2.body.id).toBe(save1.body.id);

    const listRes = await request(app).get('/api/saved-words').set('Cookie', cookies);
    expect(listRes.status).toBe(200);
    expect(listRes.body.words).toHaveLength(1);

    const csvRes = await request(app).get('/api/saved-words/export.csv').set('Cookie', cookies);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('headword,reading,meaning');
    expect(csvRes.text).toContain('記事,きじ,article; report,N3');

    const delRes = await request(app)
      .delete(`/api/saved-words/${save1.body.id}`)
      .set('Cookie', cookies);
    expect(delRes.status).toBe(200);

    const afterDel = await request(app).get('/api/saved-words').set('Cookie', cookies);
    expect(afterDel.body.words).toHaveLength(0);
  });
});
