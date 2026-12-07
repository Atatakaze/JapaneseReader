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
