import * as cheerio from 'cheerio';
import type { DatabaseSync } from 'node:sqlite';
import { createAndAnalyzeArticle, type ArticleDetail } from '../articles/service.js';
import type { AppDb } from '../db/app-db.js';
import type { AppSettings, JlptLevel } from '../settings/schema.js';
import { fetchTextWithRetry, hasJapaneseText, sleep } from './http.js';
import { getExistingArticleUrls } from './registry.js';
import type { FetchLike, FetchedArticle } from './types.js';

const YORUSHIKA_INDEX_URL = 'https://yorushika.com/lyrics/';

interface LrclibTrack {
  id: number;
  trackName?: string;
  artistName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
}

export function isYorushikaArtist(artist: string): boolean {
  const lower = artist.trim().toLowerCase();
  return lower.includes('yorushika') || artist.includes('ヨルシカ');
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function cleanLyricsText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function fetchYorushikaSongUrls(fetchImpl?: FetchLike): Promise<string[]> {
  const html = await fetchTextWithRetry(YORUSHIKA_INDEX_URL, { fetchImpl });
  const $ = cheerio.load(html);
  const urls = new Set<string>();

  $('a[href*="/lyrics/detail/"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const match = href.match(/\/lyrics\/detail\/(\d+)/);
    if (match) {
      urls.add(`https://yorushika.com/lyrics/detail/${match[1]}/?lang=ja`);
    }
  });

  return [...urls];
}

export async function fetchYorushikaSong(
  url: string,
  level: JlptLevel,
  fetchImpl?: FetchLike,
): Promise<FetchedArticle> {
  const html = await fetchTextWithRetry(url, { fetchImpl });
  const $ = cheerio.load(html);

  const rawTitle = $('.detail--wrap h2').first().text().replace(/\s+/g, ' ').trim();
  const lyricsEl = $('.lyrics--body').first();
  if (!lyricsEl.length) {
    throw new Error(`No .lyrics--body found on ${url}`);
  }

  // Convert <br> tags into newlines before extracting text
  lyricsEl.find('br').replaceWith('\n');
  const body = cleanLyricsText(lyricsEl.text());
  if (!body || !hasJapaneseText(body)) {
    throw new Error(`No Japanese lyrics extracted from ${url}`);
  }

  return {
    title: rawTitle ? `${rawTitle} — ヨルシカ` : 'ヨルシカ Song',
    body,
    source: 'yorushika',
    url,
    isAiGenerated: false,
    category: 'music',
    level,
    publishedAt: null,
  };
}

export async function fetchLrclibSongsForArtist(
  artist: string,
  level: JlptLevel,
  fetchImpl?: FetchLike,
): Promise<FetchedArticle[]> {
  const apiUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(artist)}`;
  const raw = await fetchTextWithRetry(apiUrl, {
    fetchImpl,
    accept: 'application/json',
  });

  const tracks = JSON.parse(raw) as LrclibTrack[];
  const seenTitles = new Set<string>();
  const results: FetchedArticle[] = [];

  for (const track of tracks) {
    if (track.instrumental || !track.plainLyrics || !track.id) continue;
    const body = cleanLyricsText(track.plainLyrics);
    if (!body || !hasJapaneseText(body)) continue;

    const trackName = (track.trackName || '').trim();
    const artistName = (track.artistName || artist).trim();
    if (!trackName) continue;

    const dedupeKey = trackName.toLowerCase();
    if (seenTitles.has(dedupeKey)) continue;
    seenTitles.add(dedupeKey);

    results.push({
      title: `${trackName} — ${artistName}`,
      body,
      source: 'lrclib',
      url: `https://lrclib.net/api/get/${track.id}`,
      isAiGenerated: false,
      category: 'music',
      level,
      publishedAt: null,
    });
  }

  return results;
}

export async function fetchRandomFavoriteSongs(
  appDb: AppDb,
  dictDb: DatabaseSync | null,
  settings: AppSettings,
  options: {
    count: number;
    fetchImpl?: FetchLike;
    politeDelayMs?: number;
    onStep?: (message: string) => void;
  },
): Promise<{ articles: ArticleDetail[]; warnings: string[] }> {
  const articles: ArticleDetail[] = [];
  const warnings: string[] = [];
  const artists = settings.sources.favoriteArtists;
  const delayMs = options.politeDelayMs ?? 300;

  if (options.count <= 0 || artists.length === 0) {
    return { articles, warnings };
  }

  const existingUrls = await getExistingArticleUrls(appDb);
  const shuffledArtists = shuffle(artists);

  for (let i = 0; i < options.count; i += 1) {
    const artist = shuffledArtists[i % shuffledArtists.length];
    options.onStep?.(`Finding a Japanese song by ${artist}...`);

    let imported = false;

    // Try official yorushika.com first when artist is Yorushika
    if (isYorushikaArtist(artist)) {
      try {
        const urls = await fetchYorushikaSongUrls(options.fetchImpl);
        const unseen = shuffle(urls.filter((u) => !existingUrls.has(u)));
        if (unseen.length > 0) {
          if (delayMs > 0) await sleep(delayMs);
          const song = await fetchYorushikaSong(unseen[0], settings.level, options.fetchImpl);
          const saved = await createAndAnalyzeArticle(appDb, dictDb, song);
          existingUrls.add(song.url);
          articles.push(saved);
          imported = true;
        }
      } catch (err) {
        warnings.push(
          `yorushika.com (${artist}): ${err instanceof Error ? err.message : String(err)} — trying LRCLIB`,
        );
      }
    }

    // General LRCLIB fallback (and primary for non-Yorushika artists)
    if (!imported) {
      try {
        const candidates = await fetchLrclibSongsForArtist(
          artist,
          settings.level,
          options.fetchImpl,
        );
        const unseen = shuffle(candidates.filter((c) => !existingUrls.has(c.url)));
        if (unseen.length === 0) {
          warnings.push(`No unseen Japanese lyrics found for "${artist}".`);
        } else {
          const song = unseen[0];
          const saved = await createAndAnalyzeArticle(appDb, dictDb, song);
          existingUrls.add(song.url);
          articles.push(saved);
        }
      } catch (err) {
        warnings.push(
          `Lyrics (${artist}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  return { articles, warnings };
}
