import * as cheerio from 'cheerio';
import type { FetchLike } from './types.js';

const USER_AGENT = 'JapaneseReader/0.1 (Personal Study App)';
const JP_CHAR_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

export function hasJapaneseText(text: string): boolean {
  return JP_CHAR_REGEX.test(text);
}

export function countJapaneseChars(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (JP_CHAR_REGEX.test(ch)) {
      count += 1;
    }
  }
  return count;
}

export async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchTextWithRetry(
  url: string,
  options: {
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    retries?: number;
    backoffMs?: number;
    accept?: string;
  } = {},
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const retries = options.retries ?? 2;
  const backoffMs = options.backoffMs ?? 300;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: options.accept ?? 'text/html,application/json,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const err = new Error(`HTTP ${res.status} fetching ${url}`);
        if (!retryable || attempt === retries) {
          throw err;
        }
        lastError = err;
      } else {
        return await res.text();
      }
    } catch (err) {
      lastError = err;
      if (attempt === retries) {
        throw err;
      }
    }

    await sleep(backoffMs * (attempt + 1));
  }

  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`);
}

/**
 * Strips ruby annotations (<rt>, <rp>), scripts, styles, and navigation chrome,
 * returning clean Japanese paragraphs joined by blank lines.
 */
export function extractCleanJapaneseParagraphs(
  html: string,
  selectors: string[] = ['article p', 'main p', 'p'],
): string {
  const $ = cheerio.load(html);
  $('rt, rp, script, style, noscript, nav, header, footer, aside, button, figure, figcaption').remove();

  for (const selector of selectors) {
    const paragraphs: string[] = [];
    $(selector).each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length >= 12 && hasJapaneseText(text)) {
        paragraphs.push(text);
      }
    });
    if (paragraphs.length > 0) {
      return paragraphs.join('\n\n');
    }
  }

  // Fallback to cleaned body text
  const fallback = $('body').text().replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return hasJapaneseText(fallback) ? fallback : '';
}

export function mapTagsToCategory(tags: string[], fallback = 'news'): string {
  const joined = tags
    .filter((t) => t.toLowerCase() !== 'ai-generated')
    .join(' ')
    .toLowerCase();
  if (/\b(tech|ai|computer|software|digital|it)\b|テクノロジー/.test(joined)) return 'tech';
  if (/culture|tradition|history|art|life|文化|生活/.test(joined)) return 'culture';
  if (/sport|baseball|soccer|olympic|relay|スポーツ/.test(joined)) return 'sports';
  if (/food|cooking|ramen|cuisine|グルメ|料理/.test(joined)) return 'food';
  if (/travel|tourism|trip|hotel|旅行|観光/.test(joined)) return 'travel';
  if (/business|economy|finance|market|経済|ビジネス/.test(joined)) return 'business';
  if (/science|space|nature|climate|health|科学|自然/.test(joined)) return 'science';
  if (/anime|manga|game|アニメ|漫画/.test(joined)) return 'anime-manga';
  if (/daily|school|family|日常/.test(joined)) return 'daily-life';
  return fallback;
}
