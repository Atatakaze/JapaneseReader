import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppInstance } from '../app.js';
import {
  fetchLrclibSongsForArtist,
  fetchYorushikaSong,
  fetchYorushikaSongUrls,
} from '../sources/lyrics.js';
import { nhkEasyImporter } from '../sources/nhk-easy.js';
import { createRssImporter } from '../sources/rss.js';
import { shinobiImporter } from '../sources/shinobi.js';
import type { FetchLike } from '../sources/types.js';
import { yomimaruImporter } from '../sources/yomimaru.js';

const FIXTURES: Record<string, { status?: number; body: string }> = {
  'https://yomimaru.app/news/n3/feed.json': {
    body: JSON.stringify({
      items: [
        {
          id: '1',
          url: 'https://yomimaru.app/news/2026-12-06/hakone-relay',
          title: 'The New Year Relay',
          date_published: '2026-12-06T22:00:00Z',
          tags: ['Life & Culture', 'sports', 'ai-generated', 'JLPT N3'],
        },
      ],
    }),
  },
  'https://yomimaru.app/news/2026-12-06/hakone-relay': {
    body: `<html><body><article>
      <p>English summary text that should be skipped.</p>
      <p><ruby>毎年<rt>まいとし</rt></ruby><ruby>一月<rt>いちがつ</rt></ruby>に<ruby>箱根駅伝<rt>はこねえきでん</rt></ruby>が<ruby>行<rt>おこな</rt></ruby>われます。</p>
      <p>たくさんの<ruby>人<rt>ひと</rt></ruby>がテレビで<ruby>応援<rt>おうえん</rt></ruby>しています。</p>
    </article></body></html>`,
  },
  'https://www.shinobi-japanese.com/japanese-stories': {
    body: `<html><body>
      <a href="/japanese-stories/news">News</a>
      <a href="/japanese-stories/haruka-trip-to-osaka">
        <h3>Haruka's Trip to Osaka</h3>
        <span>N3</span> <span>Travel</span>
      </a>
    </body></html>`,
  },
  'https://www.shinobi-japanese.com/japanese-stories/haruka-trip-to-osaka': {
    body: `<html><body><main>
      <p>はるかは<ruby>週末<rt>しゅうまつ</rt></ruby>に<ruby>大阪<rt>おおさか</rt></ruby>へ<ruby>旅行<rt>りょこう</rt></ruby>に<ruby>行<rt>い</rt></ruby>きました。</p>
      <p><ruby>新幹線<rt>しんかんせん</rt></ruby>の<ruby>窓<rt>まど</rt></ruby>から<ruby>富士山<rt>ふじさん</rt></ruby>が<ruby>見<rt>み</rt></ruby>えました。</p>
    </main></body></html>`,
  },
  'https://www3.nhk.or.jp/news/easy/news-list.json': {
    body: JSON.stringify([
      {
        '2026-12-08': [
          {
            news_id: 'k1001450001',
            title: '東京で新しい公園がオープンしました',
            news_prearranged_time: '2026-12-08 10:00:00',
          },
        ],
      },
    ]),
  },
  'https://www3.nhk.or.jp/news/easy/k1001450001/k1001450001.html': {
    body: `<html><body><div id="js-article-body">
      <p><ruby>東京<rt>とうきょう</rt></ruby>に<ruby>新<rt>あたら</rt></ruby>しい<ruby>公園<rt>こうえん</rt></ruby>ができました。</p>
    </div></body></html>`,
  },
  'https://example.jp/rss.xml': {
    body: `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><title>JP Tech</title>
        <item>
          <title>新しいAI技術について</title>
          <link>https://example.jp/posts/ai-tech</link>
          <pubDate>Mon, 08 Dec 2026 09:00:00 GMT</pubDate>
          <description><![CDATA[<p>最近、新しいAI技術が急速に発展しています。多くの企業が日々の業務にAIを取り入れており、働き方も大きく変わりつつあります。これからも新しいサービスが増えていくと考えられています。</p>]]></description>
        </item>
      </channel></rss>`,
  },
  'https://yorushika.com/lyrics/': {
    body: `<html><body>
      <a href="/lyrics/detail/54/">又三郎</a>
      <a href="/lyrics/detail/54/?lang=ja">又三郎</a>
    </body></html>`,
  },
  'https://yorushika.com/lyrics/detail/54/?lang=ja': {
    body: `<html><body><div class="detail--wrap">
      <h2>又三郎</h2>
      <div class="lyrics--body">
        水溜りに足を突っ込んで<br />
        貴方は大きなあくびをする<br /><br />
        風を待っていたんだ
      </div>
    </div></body></html>`,
  },
  'https://lrclib.net/api/search?q=YOASOBI': {
    body: JSON.stringify([
      {
        id: 1001,
        trackName: '夜に駆ける',
        artistName: 'YOASOBI',
        instrumental: false,
        plainLyrics: '沈むように溶けてゆくように\n二人だけの空が広がる夜に',
      },
      {
        id: 1002,
        trackName: 'Instrumental Track',
        artistName: 'YOASOBI',
        instrumental: true,
        plainLyrics: null,
      },
    ]),
  },
};

function makeMockFetch(overrides: Record<string, { status?: number; body: string }> = {}): FetchLike {
  const table = { ...FIXTURES, ...overrides };
  return async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    const hit = table[url];
    if (!hit) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(hit.body, { status: hit.status ?? 200 });
  };
}

describe('Real article source importers (offline fixtures)', () => {
  const instances: AppInstance[] = [];

  afterEach(() => {
    while (instances.length > 0) {
      const inst = instances.pop();
      inst?.dictCtx.close();
      inst?.db.close();
    }
  });

  it('parses Yomimaru feed + article, strips source furigana, and preserves ai-generated flag', async () => {
    const fetchImpl = makeMockFetch();
    const list = await yomimaruImporter.fetchList({
      level: 'N3',
      categories: ['culture', 'sports'],
      fetchImpl,
    });
    expect(list).toHaveLength(1);
    expect(list[0].isAiGenerated).toBe(true);
    expect(list[0].category).toBe('culture');

    const article = await yomimaruImporter.fetchArticle(list[0], { fetchImpl });
    expect(article.body).toContain('毎年一月に箱根駅伝が行われます。');
    expect(article.body).not.toContain('まいとし');
    expect(article.body).not.toContain('English summary');
  });

  it('parses Shinobi, NHK Easy, and custom RSS fixtures cleanly', async () => {
    const fetchImpl = makeMockFetch();

    const shinobiList = await shinobiImporter.fetchList({
      level: 'N3',
      categories: ['travel'],
      fetchImpl,
    });
    expect(shinobiList).toHaveLength(1);
    expect(shinobiList[0].level).toBe('N3');
    const shinobiArt = await shinobiImporter.fetchArticle(shinobiList[0], { fetchImpl });
    expect(shinobiArt.body).toContain('はるかは週末に大阪へ旅行に行きました。');
    expect(shinobiArt.body).not.toContain('しゅうまつ');

    const nhkList = await nhkEasyImporter.fetchList({
      level: 'N4',
      categories: ['news'],
      fetchImpl,
    });
    expect(nhkList).toHaveLength(1);
    const nhkArt = await nhkEasyImporter.fetchArticle(nhkList[0], { fetchImpl });
    expect(nhkArt.body).toBe('東京に新しい公園ができました。');

    const rss = createRssImporter({
      id: 'jp-tech',
      name: 'JP Tech',
      url: 'https://example.jp/rss.xml',
      category: 'tech',
      enabled: true,
    });
    const rssList = await rss.fetchList({ level: 'N3', categories: ['tech'], fetchImpl });
    expect(rssList).toHaveLength(1);
    const rssArt = await rss.fetchArticle(rssList[0], { fetchImpl });
    expect(rssArt.category).toBe('tech');
    expect(rssArt.body).toContain('新しいAI技術が急速に発展しています');
  });

  it('handles partial source failure with warnings while importing from healthy sources and skips duplicates', async () => {
    // Yomimaru returns 500, Shinobi succeeds
    const fetchImpl = makeMockFetch({
      'https://yomimaru.app/news/n3/feed.json': { status: 500, body: 'Server Error' },
    });

    const instance = await createApp({
      dbPath: ':memory:',
      dictDbPath: ':memory:',
      appUsernameEnv: 'tester',
      appPasswordEnv: 'sources-test-pw',
      disableRateLimit: true,
      cookieSecure: 'false',
      fetchImpl,
    });
    instances.push(instance);

    const loginRes = await request(instance.app)
      .post('/api/auth/login')
      .send({ username: 'tester', apiKey: 'sources-test-pw' });
    const cookies = loginRes.headers['set-cookie'] as string[];

    const imp1 = await request(instance.app)
      .post('/api/sources/import-now')
      .set('Cookie', cookies)
      .send({ count: 2 });

    expect(imp1.status).toBe(200);
    expect(imp1.body.imported).toHaveLength(1);
    expect(imp1.body.imported[0].source).toBe('shinobi');
    expect(imp1.body.warnings.length).toBeGreaterThanOrEqual(1);

    // Health status records warning for yomimaru and ok for shinobi
    const statusRes = await request(instance.app)
      .get('/api/sources/status')
      .set('Cookie', cookies);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.health.yomimaru.status).toBe('warning');
    expect(statusRes.body.health.shinobi.status).toBe('ok');

    // Second import skips already-imported Shinobi URL
    const imp2 = await request(instance.app)
      .post('/api/sources/import-now')
      .set('Cookie', cookies)
      .send({ count: 2 });
    expect(imp2.status).toBe(200);
    expect(imp2.body.imported).toHaveLength(0);
  });

  it('fetches Yorushika official lyrics and LRCLIB Japanese lyrics from fixtures', async () => {
    const fetchImpl = makeMockFetch();

    const urls = await fetchYorushikaSongUrls(fetchImpl);
    expect(urls).toEqual(['https://yorushika.com/lyrics/detail/54/?lang=ja']);

    const ySong = await fetchYorushikaSong(urls[0], 'N3', fetchImpl);
    expect(ySong.title).toBe('又三郎 — ヨルシカ');
    expect(ySong.source).toBe('yorushika');
    expect(ySong.category).toBe('music');
    expect(ySong.body).toContain('水溜りに足を突っ込んで');
    expect(ySong.body).toContain('風を待っていたんだ');

    const lrclibSongs = await fetchLrclibSongsForArtist('YOASOBI', 'N3', fetchImpl);
    expect(lrclibSongs).toHaveLength(1);
    expect(lrclibSongs[0].title).toBe('夜に駆ける — YOASOBI');
    expect(lrclibSongs[0].source).toBe('lrclib');
  });
});
