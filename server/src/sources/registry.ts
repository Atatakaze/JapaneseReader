import type { DatabaseSync } from 'node:sqlite';
import { createAndAnalyzeArticle, type ArticleDetail } from '../articles/service.js';
import type { AppDb } from '../db/app-db.js';
import type { AppSettings } from '../settings/schema.js';
import { recordSourceHealth } from './health.js';
import { sleep } from './http.js';
import { nhkEasyImporter } from './nhk-easy.js';
import { createRssImporter } from './rss.js';
import { shinobiImporter } from './shinobi.js';
import type { ArticleImporter, FetchLike } from './types.js';
import { yomimaruImporter } from './yomimaru.js';

export function getEnabledImporters(settings: AppSettings): ArticleImporter[] {
  const list: ArticleImporter[] = [];
  if (settings.sources.yomimaru) list.push(yomimaruImporter);
  if (settings.sources.shinobi) list.push(shinobiImporter);
  if (settings.sources.nhkEasy) list.push(nhkEasyImporter);
  for (const feed of settings.sources.customRss) {
    if (feed.enabled) {
      list.push(createRssImporter(feed));
    }
  }
  return list;
}

export async function getExistingArticleUrls(appDb: AppDb): Promise<Set<string>> {
  const rows = await appDb.queryAll<{ url: string }>(
    'SELECT url FROM articles WHERE url IS NOT NULL',
  );
  return new Set(rows.map((r) => r.url));
}

export interface FetchRealArticlesResult {
  articles: ArticleDetail[];
  warnings: string[];
}

export async function fetchRealArticles(
  appDb: AppDb,
  dictDb: DatabaseSync | null,
  settings: AppSettings,
  options: {
    count: number;
    fetchImpl?: FetchLike;
    politeDelayMs?: number;
    onStep?: (message: string) => void;
  },
): Promise<FetchRealArticlesResult> {
  const importers = getEnabledImporters(settings);
  const existingUrls = await getExistingArticleUrls(appDb);
  const articles: ArticleDetail[] = [];
  const warnings: string[] = [];
  const delayMs = options.politeDelayMs ?? 300;

  if (options.count <= 0 || importers.length === 0) {
    return { articles, warnings };
  }

  for (const importer of importers) {
    if (articles.length >= options.count) break;

    options.onStep?.(`Fetching list from ${importer.label}...`);
    try {
      const candidates = await importer.fetchList({
        level: settings.level,
        categories: settings.categories,
        limit: 15,
        fetchImpl: options.fetchImpl,
      });

      await recordSourceHealth(appDb, importer.id, {
        status: 'ok',
        lastError: null,
        itemCount: candidates.length,
      });

      const unseen = candidates.filter((c) => !existingUrls.has(c.url));
      const preferred = [
        ...unseen.filter((c) => settings.categories.includes(c.category)),
        ...unseen.filter((c) => !settings.categories.includes(c.category)),
      ];

      for (const candidate of preferred) {
        if (articles.length >= options.count) break;

        try {
          if (delayMs > 0) await sleep(delayMs);
          options.onStep?.(`Importing "${candidate.title}" (${importer.label})...`);
          const fetched = await importer.fetchArticle(candidate, {
            fetchImpl: options.fetchImpl,
          });
          const saved = await createAndAnalyzeArticle(appDb, dictDb, fetched);
          existingUrls.add(fetched.url);
          articles.push(saved);
          if (importers.length > 1) {
            break;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          warnings.push(`${importer.label}: ${msg}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordSourceHealth(appDb, importer.id, {
        status: 'warning',
        lastError: msg,
        itemCount: 0,
      });
      warnings.push(`${importer.label}: ${msg}`);
    }
  }

  return { articles, warnings };
}
