import { extractCleanJapaneseParagraphs, fetchTextWithRetry } from './http.js';
import type {
  ArticleImporter,
  FetchLike,
  FetchedArticle,
  SourceArticleCandidate,
  SourceFetchOptions,
} from './types.js';

interface NhkEasyItem {
  news_id?: string;
  title?: string;
  news_prearranged_time?: string;
}

export const nhkEasyImporter: ArticleImporter = {
  id: 'nhk-easy',
  label: 'NHK News Web Easy',

  async fetchList(opts: SourceFetchOptions): Promise<SourceArticleCandidate[]> {
    const raw = await fetchTextWithRetry('https://www3.nhk.or.jp/news/easy/news-list.json', {
      fetchImpl: opts.fetchImpl,
      accept: 'application/json',
    });

    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Array<Record<string, NhkEasyItem[]>>;
    const limit = opts.limit ?? 15;
    const candidates: SourceArticleCandidate[] = [];

    for (const dayBucket of parsed) {
      for (const items of Object.values(dayBucket)) {
        for (const item of items) {
          if (!item.news_id || !item.title) continue;
          candidates.push({
            title: item.title.trim(),
            url: `https://www3.nhk.or.jp/news/easy/${item.news_id}/${item.news_id}.html`,
            source: 'nhk-easy',
            category: 'news',
            level: 'N4',
            isAiGenerated: false,
            publishedAt: item.news_prearranged_time ?? null,
          });
          if (candidates.length >= limit) {
            return candidates;
          }
        }
      }
    }

    return candidates;
  },

  async fetchArticle(
    candidate: SourceArticleCandidate,
    opts?: { fetchImpl?: FetchLike },
  ): Promise<FetchedArticle> {
    const html = await fetchTextWithRetry(candidate.url, {
      fetchImpl: opts?.fetchImpl,
    });

    const body = extractCleanJapaneseParagraphs(html, [
      '#js-article-body p',
      '.article-main__body p',
      'article p',
      'p',
    ]);

    if (!body) {
      throw new Error(`No Japanese text extracted from NHK Easy article: ${candidate.url}`);
    }

    return {
      title: candidate.title,
      body,
      source: 'nhk-easy',
      url: candidate.url,
      isAiGenerated: false,
      category: 'news',
      level: candidate.level,
      publishedAt: candidate.publishedAt,
    };
  },
};
