import type { JlptLevel } from '../settings/schema.js';
import {
  extractCleanJapaneseParagraphs,
  fetchTextWithRetry,
  mapTagsToCategory,
} from './http.js';
import type {
  ArticleImporter,
  FetchLike,
  FetchedArticle,
  SourceArticleCandidate,
  SourceFetchOptions,
} from './types.js';

interface YomimaruFeedItem {
  id?: string;
  url?: string;
  title?: string;
  summary?: string;
  date_published?: string;
  tags?: string[];
}

interface YomimaruFeed {
  items?: YomimaruFeedItem[];
}

function feedLevelSlug(level: JlptLevel): string {
  // Yomimaru publishes per-level feeds (n4, n3, n2, n1); N5 falls back to n4
  if (level === 'N5') return 'n4';
  return level.toLowerCase();
}

export const yomimaruImporter: ArticleImporter = {
  id: 'yomimaru',
  label: 'Yomimaru (Yominews)',

  async fetchList(opts: SourceFetchOptions): Promise<SourceArticleCandidate[]> {
    const slug = feedLevelSlug(opts.level);
    const feedUrl = `https://yomimaru.app/news/${slug}/feed.json`;
    const raw = await fetchTextWithRetry(feedUrl, {
      fetchImpl: opts.fetchImpl,
      accept: 'application/feed+json, application/json',
    });

    const parsed = JSON.parse(raw) as YomimaruFeed;
    const items = parsed.items || [];
    const limit = opts.limit ?? 15;

    const candidates: SourceArticleCandidate[] = [];
    for (const item of items) {
      if (!item.url || !item.title) continue;
      const tags = item.tags || [];
      const isAiGenerated = tags.some((t) => t.toLowerCase() === 'ai-generated');
      const category = mapTagsToCategory(tags, 'news');

      candidates.push({
        title: item.title.trim(),
        url: item.url,
        source: 'yomimaru',
        category,
        level: opts.level,
        isAiGenerated,
        publishedAt: item.date_published ?? null,
      });

      if (candidates.length >= limit) break;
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
      'article .japanese-text p',
      'article p',
      'main p',
      'p',
    ]);

    if (!body) {
      throw new Error(`No Japanese text extracted from Yomimaru article: ${candidate.url}`);
    }

    return {
      title: candidate.title,
      body,
      source: 'yomimaru',
      url: candidate.url,
      isAiGenerated: candidate.isAiGenerated,
      category: candidate.category,
      level: candidate.level,
      publishedAt: candidate.publishedAt,
    };
  },
};
