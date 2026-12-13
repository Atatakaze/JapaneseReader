import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';
import {
  importJmdictEntries,
  importKanjidicCharacters,
  writeDictionaryMeta,
  type JmdictSimplifiedWord,
  type KanjidicSimplifiedChar,
} from '../dict/importer.js';

const SAMPLE_WORDS: JmdictSimplifiedWord[] = [
  {
    id: '1358280',
    kanji: [{ common: true, text: '食べる' }],
    kana: [{ common: true, text: 'たべる' }],
    sense: [
      {
        partOfSpeech: ['v1', 'vt'],
        gloss: [
          { lang: 'eng', text: 'to eat' },
          { lang: 'eng', text: 'to live on' },
        ],
      },
    ],
  },
  {
    id: '1221470',
    kanji: [{ common: true, text: '記事' }],
    kana: [{ common: true, text: 'きじ' }],
    sense: [
      {
        partOfSpeech: ['n'],
        gloss: [
          { lang: 'eng', text: 'article' },
          { lang: 'eng', text: 'news story' },
          { lang: 'eng', text: 'report' },
        ],
      },
    ],
  },
  {
    id: '1589350',
    kanji: [{ common: true, text: '読む' }],
    kana: [{ common: true, text: 'よむ' }],
    sense: [
      {
        partOfSpeech: ['v5m', 'vt'],
        gloss: [{ lang: 'eng', text: 'to read' }],
      },
    ],
  },
];

const SAMPLE_KANJI: KanjidicSimplifiedChar[] = [
  {
    literal: '食',
    misc: { grade: 2, strokeCounts: [9], frequency: 328, jlptLevel: 4 },
    readingMeaning: {
      groups: [
        {
          readings: [
            { type: 'ja_on', value: 'ショク' },
            { type: 'ja_kun', value: 'た.べる' },
          ],
          meanings: [
            { lang: 'en', value: 'eat' },
            { lang: 'en', value: 'food' },
          ],
        },
      ],
    },
  },
  {
    literal: '読',
    misc: { grade: 2, strokeCounts: [14], frequency: 618, jlptLevel: 4 },
    readingMeaning: {
      groups: [
        {
          readings: [
            { type: 'ja_on', value: 'ドク' },
            { type: 'ja_kun', value: 'よ.む' },
          ],
          meanings: [{ lang: 'en', value: 'read' }],
        },
      ],
    },
  },
];

describe('Dictionary & Grammar API', () => {
  const instances: AppInstance[] = [];

  async function bootAuthed() {
    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'dict-test-pass',
      disableRateLimit: true,
      cookieSecure: 'false',
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'dict-test-pass' });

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

  it('reports unready dictionary initially, seeds grammar points, and imports fixtures cleanly', async () => {
    const { app, dictCtx, cookies } = await bootAuthed();

    const before = await request(app).get('/api/dict/status').set('Cookie', cookies);
    expect(before.status).toBe(200);
    expect(before.body.ready).toBe(false);
    expect(before.body.wordCount).toBe(0);
    expect(before.body.grammarCount).toBeGreaterThanOrEqual(60);

    importJmdictEntries(dictCtx.db, SAMPLE_WORDS);
    importKanjidicCharacters(dictCtx.db, SAMPLE_KANJI);
    writeDictionaryMeta(dictCtx.db, 'fixture-test');

    const after = await request(app).get('/api/dict/status').set('Cookie', cookies);
    expect(after.status).toBe(200);
    expect(after.body.ready).toBe(true);
    expect(after.body.wordCount).toBe(3);
    expect(after.body.kanjiCount).toBe(2);
    expect(after.body.source).toBe('fixture-test');
  });

  it('searches words by kanji, kana, romaji, and English and returns word details', async () => {
    const { app, dictCtx, cookies } = await bootAuthed();
    importJmdictEntries(dictCtx.db, SAMPLE_WORDS);

    // Kanji
    const byKanji = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'words', q: '食べる' })
      .set('Cookie', cookies);
    expect(byKanji.status).toBe(200);
    expect(byKanji.body.results[0]?.id).toBe('1358280');

    // Kana
    const byKana = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'words', q: 'きじ' })
      .set('Cookie', cookies);
    expect(byKana.body.results[0]?.primaryKanji).toBe('記事');

    // Romaji
    const byRomaji = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'words', q: 'taberu' })
      .set('Cookie', cookies);
    expect(byRomaji.body.results[0]?.id).toBe('1358280');

    // English FTS5
    const byEnglish = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'words', q: 'news story' })
      .set('Cookie', cookies);
    expect(byEnglish.body.results[0]?.id).toBe('1221470');

    // Detail + 404
    const detail = await request(app).get('/api/dict/word/1358280').set('Cookie', cookies);
    expect(detail.status).toBe(200);
    expect(detail.body.primaryKanji).toBe('食べる');
    expect(detail.body.jishoUrl).toContain('jisho.org');
    expect(detail.body.weblioUrl).toContain('weblio.jp');

    const missing = await request(app).get('/api/dict/word/9999999').set('Cookie', cookies);
    expect(missing.status).toBe(404);
  });

  it('searches kanji and grammar with level filter and exposes /tokenize', async () => {
    const { app, dictCtx, cookies } = await bootAuthed();
    importKanjidicCharacters(dictCtx.db, SAMPLE_KANJI);

    const kanjiByChar = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'kanji', q: '食べる' })
      .set('Cookie', cookies);
    expect(kanjiByChar.status).toBe(200);
    expect(kanjiByChar.body.results[0]?.literal).toBe('食');

    const kanjiByEng = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'kanji', q: 'read' })
      .set('Cookie', cookies);
    expect(kanjiByEng.body.results[0]?.literal).toBe('読');

    const kanjiDetail = await request(app)
      .get(`/api/dict/kanji/${encodeURIComponent('食')}`)
      .set('Cookie', cookies);
    expect(kanjiDetail.status).toBe(200);
    expect(kanjiDetail.body.strokeCount).toBe(9);

    const grammarSearch = await request(app)
      .get('/api/dict/search')
      .query({ tab: 'grammar', q: 'わけ', level: 'N3' })
      .set('Cookie', cookies);
    expect(grammarSearch.status).toBe(200);
    expect(grammarSearch.body.results.length).toBeGreaterThanOrEqual(2);
    expect(grammarSearch.body.results.every((g: { level: string }) => g.level === 'N3')).toBe(true);

    const grammarDetail = await request(app)
      .get('/api/dict/grammar/n3-wake-de-wa-nai')
      .set('Cookie', cookies);
    expect(grammarDetail.status).toBe(200);
    expect(grammarDetail.body.pattern).toBe('～わけではない');

    const tokRes = await request(app)
      .post('/api/dict/tokenize')
      .set('Cookie', cookies)
      .send({ text: '日本語を読む' });
    expect(tokRes.status).toBe(200);
    expect(tokRes.body.tokens.length).toBeGreaterThanOrEqual(3);
  });
});
