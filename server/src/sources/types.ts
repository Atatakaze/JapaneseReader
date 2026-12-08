import type { JlptLevel } from '../settings/schema.js';

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface SourceFetchOptions {
  level: JlptLevel;
  categories: string[];
  limit?: number;
  fetchImpl?: FetchLike;
  politeDelayMs?: number;
}

export interface SourceArticleCandidate {
  title: string;
  url: string;
  source: string;
  category: string;
  level: JlptLevel;
  isAiGenerated: boolean;
  publishedAt: string | null;
  inlineBody?: string;
}

export interface FetchedArticle {
  title: string;
  body: string;
  source: string;
  url: string;
  isAiGenerated: boolean;
  category: string;
  level: JlptLevel;
  publishedAt: string | null;
}

export interface ArticleImporter {
  readonly id: string;
  readonly label: string;
  fetchList(opts: SourceFetchOptions): Promise<SourceArticleCandidate[]>;
  fetchArticle(
    candidate: SourceArticleCandidate,
    opts?: { fetchImpl?: FetchLike },
  ): Promise<FetchedArticle>;
}
