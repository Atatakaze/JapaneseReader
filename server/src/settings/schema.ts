import { z } from 'zod';

export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'] as const;
export type JlptLevel = (typeof JLPT_LEVELS)[number];

export const AVAILABLE_CATEGORIES = [
  'news',
  'daily-life',
  'culture',
  'travel',
  'business',
  'tech',
  'food',
  'anime-manga',
  'science',
  'sports',
] as const;

export const CustomRssFeedSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().url().max(500),
  category: z.string().trim().min(1).max(40),
  enabled: z.boolean(),
});

export const ModelPriceSchema = z.object({
  inputPer1M: z.number().nonnegative().max(1000),
  outputPer1M: z.number().nonnegative().max(1000),
});

export const DailyPackSettingsSchema = z.object({
  realCount: z.number().int().min(0).max(10),
  llmCount: z.number().int().min(0).max(10),
  songCount: z.number().int().min(0).max(5),
  vocabCount: z.number().int().min(0).max(50),
});

export const SourcesSettingsSchema = z.object({
  yomimaru: z.boolean(),
  shinobi: z.boolean(),
  nhkEasy: z.boolean(),
  customRss: z.array(CustomRssFeedSchema).max(50),
  favoriteArtists: z.array(z.string().trim().min(1).max(80)).max(30),
});

export const GeminiSettingsSchema = z.object({
  model: z.string().trim().min(1).max(80),
  priceTableUsd: z.record(z.string().min(1).max(80), ModelPriceSchema),
  usdToTwd: z.number().positive().max(1000),
  startingCreditTwd: z.number().nonnegative().max(1_000_000),
  monthlyBudgetTwd: z.number().nonnegative().max(1_000_000),
});

export const AppSettingsSchema = z.object({
  level: z.enum(JLPT_LEVELS),
  categories: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  dailyPack: DailyPackSettingsSchema,
  sources: SourcesSettingsSchema,
  explanationLanguage: z.enum(['en']),
  gemini: GeminiSettingsSchema,
});

export const UpdateSettingsSchema = z
  .object({
    level: z.enum(JLPT_LEVELS).optional(),
    categories: z.array(z.string().trim().min(1).max(40)).min(1).max(20).optional(),
    dailyPack: DailyPackSettingsSchema.partial().optional(),
    sources: SourcesSettingsSchema.partial().optional(),
    explanationLanguage: z.enum(['en']).optional(),
    gemini: GeminiSettingsSchema.partial()
      .extend({
        apiKey: z.string().max(300).optional(),
      })
      .optional(),
  })
  .strict();

export type CustomRssFeed = z.infer<typeof CustomRssFeedSchema>;
export type ModelPrice = z.infer<typeof ModelPriceSchema>;
export type AppSettings = z.infer<typeof AppSettingsSchema>;
export type UpdateSettingsPatch = z.infer<typeof UpdateSettingsSchema>;

export interface PublicGeminiSettings extends z.infer<typeof GeminiSettingsSchema> {
  hasApiKey: boolean;
  apiKeySource: 'session' | 'settings' | 'env' | 'none';
  apiKeyPreview: string | null;
}

export interface PublicSettings extends Omit<AppSettings, 'gemini'> {
  gemini: PublicGeminiSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  level: 'N3',
  categories: ['news', 'daily-life', 'culture', 'tech'],
  dailyPack: {
    realCount: 2,
    llmCount: 2,
    songCount: 1,
    vocabCount: 10,
  },
  sources: {
    yomimaru: true,
    shinobi: true,
    nhkEasy: false,
    customRss: [],
    favoriteArtists: ['ヨルシカ'],
  },
  explanationLanguage: 'en',
  gemini: {
    model: 'gemini-3.8-flash',
    priceTableUsd: {
      'gemini-3.8-flash': { inputPer1M: 0.3, outputPer1M: 2.5 },
    },
    usdToTwd: 32,
    startingCreditTwd: 320,
    monthlyBudgetTwd: 100,
  },
};
