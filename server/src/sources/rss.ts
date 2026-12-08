import * as cheerio from 'cheerio';
import type { CustomRssFeed } from '../settings/schema.js';
import {
  countJapaneseChars,
  extractCleanJapaneseParagraphs,
  fetchTextWithRetry,
} from './http.js';
import type {
  ArticleImporter,
  FetchLike,
  FetchedArticle,
  SourceArticleCandidate,
  SourceFetchOptions,
} from './types.js';

export function createRssImporter(feed: CustomRssFeed): ArticleImporter {
  return {
    id: `rss:${feed.id}`,
    label: feed.name,

    async fetchList(opts: SourceFetchOptions): Promise<SourceArticleCandidate[]> {
      const xml = await fetchTextWithRetry(feed.url, {
        fetchImpl: opts.fetchImpl,
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      });

      const $ = cheerio.load(xml, { xmlMode: true });
      const candidates: SourceArticleCandidate[] = [];
      const limit = opts.limit ?? 15;

      // Support both RSS 2.0 (<item>) and Atom (<entry>)
      const nodes = $('item').length > 0 ? $('item') : $('entry');

      nodes.each((_, el) => {
        if (candidates.length >= limit) return;
        const node = $(el);
        const title = node.find('title').first().text().trim();
        const link =
          node.find('link').first().attr('href')?.trim() ||
          node.find('link').first().text().trim();
        if (!title || !link) return;

        const pubDate =
          node.find('pubDate, published, updated').first().text().trim() || null;

        const encoded =
          node.find('content\\:encoded').first().text() ||
          node.find('content').first().text() ||
          node.find('description, summary').first().text() ||
          '';

        const cleanedInline = encoded
          ? extractCleanJapaneseParagraphs(`<div>${encoded}</div>`, ['p', 'div'])
          : '';

        candidates.push({
          title,
          url: link,
          source: `rss:${feed.name}`,
          category: feed.category,
          level: opts.level,
          isAiGenerated: false,
          publishedAt: pubDate,
          inlineBody: countJapaneseChars(cleanedInline) >= 80 ? cleanedInline : undefined,
        });
      });

      return candidates;
    },

    async fetchArticle(
      candidate: SourceArticleCandidate,
      opts?: { fetchImpl?: FetchLike },
    ): Promise<FetchedArticle> {
      let body = candidate.inlineBody || '';

      if (!body) {
        const html = await fetchTextWithRetry(candidate.url, {
          fetchImpl: opts?.fetchImpl,
        });
        body = extractCleanJapaneseParagraphs(html, ['article p', 'main p', 'p']);
      }

      if (!body) {
        throw new Error(`No Japanese text extracted from RSS article: ${candidate.url}`);
      }

      return {
        title: candidate.title,
        body,
        source: candidate.source,
        url: candidate.url,
        isAiGenerated: false,
        category: candidate.category,
        level: candidate.level,
        publishedAt: candidate.publishedAt,
      };
    },
  };
}
