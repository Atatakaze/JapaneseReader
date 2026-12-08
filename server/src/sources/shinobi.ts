import * as cheerio from 'cheerio';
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

const SHINOBI_BASE = 'https://www.shinobi-japanese.com';

function detectLevelFromText(text: string, fallback: JlptLevel): JlptLevel {
  const match = text.match(/\b(N[1-5])\b/i);
  if (match) {
    return match[1].toUpperCase() as JlptLevel;
  }
  return fallback;
}

export const shinobiImporter: ArticleImporter = {
  id: 'shinobi',
  label: 'Shinobi Japanese',

  async fetchList(opts: SourceFetchOptions): Promise<SourceArticleCandidate[]> {
    const html = await fetchTextWithRetry(`${SHINOBI_BASE}/japanese-stories`, {
      fetchImpl: opts.fetchImpl,
    });

    const $ = cheerio.load(html);
    const seen = new Set<string>();
    const candidates: SourceArticleCandidate[] = [];
    const limit = opts.limit ?? 20;

    $('a[href^="/japanese-stories/"]').each((_, el) => {
      if (candidates.length >= limit) return;
      const href = $(el).attr('href')?.trim();
      if (!href || href === '/japanese-stories/news' || href.endsWith('/japanese-stories/')) {
        return;
      }

      const url = `${SHINOBI_BASE}${href}`;
      if (seen.has(url)) return;
      seen.add(url);

      const cardText = $(el).text().replace(/\s+/g, ' ').trim();
      const heading = $(el).find('h2, h3, h4').first().text().trim() || cardText;
      if (!heading) return;

      const detectedLevel = detectLevelFromText(cardText, opts.level);
      const category = mapTagsToCategory([cardText, href], 'culture');

      candidates.push({
        title: heading.slice(0, 180),
        url,
        source: 'shinobi',
        category,
        level: detectedLevel,
        isAiGenerated: false,
        publishedAt: null,
      });
    });

    // Prefer stories matching user's level first
    return candidates.sort((a, b) => {
      const aMatch = a.level === opts.level ? 0 : 1;
      const bMatch = b.level === opts.level ? 0 : 1;
      return aMatch - bMatch;
    });
  },

  async fetchArticle(
    candidate: SourceArticleCandidate,
    opts?: { fetchImpl?: FetchLike },
  ): Promise<FetchedArticle> {
    const html = await fetchTextWithRetry(candidate.url, {
      fetchImpl: opts?.fetchImpl,
    });

    const body = extractCleanJapaneseParagraphs(html, [
      'article p',
      'main p',
      '.story-content p',
      'p',
    ]);

    if (!body) {
      throw new Error(`No Japanese text extracted from Shinobi story: ${candidate.url}`);
    }

    return {
      title: candidate.title,
      body,
      source: 'shinobi',
      url: candidate.url,
      isAiGenerated: false,
      category: candidate.category,
      level: candidate.level,
      publishedAt: candidate.publishedAt,
    };
  },
};
