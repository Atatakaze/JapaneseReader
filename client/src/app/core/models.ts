export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
export type JlptLevel = (typeof JLPT_LEVELS)[number];

export const AVAILABLE_CATEGORIES = [
  { id: 'news', label: 'News' },
  { id: 'daily-life', label: 'Daily Life' },
  { id: 'culture', label: 'Culture' },
  { id: 'travel', label: 'Travel' },
  { id: 'business', label: 'Business' },
  { id: 'tech', label: 'Tech' },
  { id: 'food', label: 'Food' },
  { id: 'anime-manga', label: 'Anime & Manga' },
  { id: 'science', label: 'Science' },
  { id: 'sports', label: 'Sports' },
] as const;

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
}

export interface CustomRssFeed {
  id: string;
  name: string;
  url: string;
  category: string;
  enabled: boolean;
}

export interface ModelPrice {
  inputPer1M: number;
  outputPer1M: number;
}

export interface PublicSettings {
  level: JlptLevel;
  categories: string[];
  dailyPack: {
    realCount: number;
    llmCount: number;
    vocabCount: number;
    grammarCount: number;
  };
  sources: {
    yomimaru: boolean;
    shinobi: boolean;
    nhkEasy: boolean;
    customRss: CustomRssFeed[];
  };
  explanationLanguage: 'en';
  gemini: {
    model: string;
    priceTableUsd: Record<string, ModelPrice>;
    usdToTwd: number;
    startingCreditTwd: number;
    monthlyBudgetTwd: number;
    hasApiKey: boolean;
    apiKeySource: 'settings' | 'env' | 'none';
    apiKeyPreview: string | null;
  };
}

export interface UpdateSettingsPatch {
  level?: JlptLevel;
  categories?: string[];
  dailyPack?: Partial<PublicSettings['dailyPack']>;
  sources?: Partial<PublicSettings['sources']>;
  explanationLanguage?: 'en';
  gemini?: Partial<{
    apiKey: string;
    model: string;
    priceTableUsd: Record<string, ModelPrice>;
    usdToTwd: number;
    startingCreditTwd: number;
    monthlyBudgetTwd: number;
  }>;
}

export interface UsageSummary {
  todayTokens: number;
  todayCostUsd: number;
  todayCostTwd: number;
  monthTokens: number;
  monthCostUsd: number;
  monthCostTwd: number;
  monthlyBudgetTwd: number;
  startingCreditTwd: number;
  estimatedRemainingCreditTwd: number;
  usdToTwd: number;
  spendUrl: string;
}

export type DictTab = 'words' | 'kanji' | 'grammar';

export interface DictImportJob {
  state: 'idle' | 'running' | 'done' | 'error';
  mode: 'common' | 'full' | null;
  phase: string;
  progress: number;
  error: string | null;
}

export interface DictStatus {
  ready: boolean;
  wordCount: number;
  kanjiCount: number;
  grammarCount: number;
  importedAt: string | null;
  source: string | null;
  importJob: DictImportJob;
}

export interface WordSearchItem {
  id: string;
  primaryKanji: string | null;
  primaryKana: string;
  common: boolean;
  jlpt: string | null;
  glossPreview: string;
}

export interface WordDetail {
  id: string;
  primaryKanji: string | null;
  primaryKana: string;
  common: boolean;
  jlpt: string | null;
  kanji: Array<{ text: string; common: boolean }>;
  kana: Array<{ text: string; common: boolean }>;
  senses: Array<{ pos: string[]; glosses: string[] }>;
  jishoUrl: string;
  weblioUrl: string;
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}

export interface KanjiItem {
  literal: string;
  meanings: string[];
  onReadings: string[];
  kunReadings: string[];
  grade: number | null;
  strokeCount: number | null;
  jlpt: number | null;
  frequency: number | null;
}

export interface KanjiDetail extends KanjiItem {
  jishoUrl: string;
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}

export interface GrammarPoint {
  id: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  exampleJp: string;
  exampleEn: string;
  detailedExplanation: string | null;
}

export interface GrammarDetail extends GrammarPoint {
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}
