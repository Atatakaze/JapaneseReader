import type { DatabaseSync } from 'node:sqlite';
import {
  AppSettingsSchema,
  DEFAULT_SETTINGS,
  UpdateSettingsSchema,
  type AppSettings,
  type PublicSettings,
} from './schema.js';

const SETTINGS_KEY = 'app_settings';
const API_KEY_SETTING = 'gemini_api_key';

function getSettingValue(db: DatabaseSync, key: string): string | null {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

function setSettingValue(db: DatabaseSync, key: string, value: string): void {
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, nowIso);
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) {
    return '****';
  }
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function getEffectiveApiKey(
  db: DatabaseSync,
  geminiApiKeyEnv: string,
): { key: string | null; source: 'settings' | 'env' | 'none' } {
  const stored = (getSettingValue(db, API_KEY_SETTING) || '').trim();
  if (stored) {
    return { key: stored, source: 'settings' };
  }
  const envKey = geminiApiKeyEnv.trim();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  return { key: null, source: 'none' };
}

export function getSettings(db: DatabaseSync): AppSettings {
  const raw = getSettingValue(db, SETTINGS_KEY);
  if (!raw) {
    return structuredClone(DEFAULT_SETTINGS);
  }

  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = {
      level: parsed.level ?? DEFAULT_SETTINGS.level,
      categories: parsed.categories ?? [...DEFAULT_SETTINGS.categories],
      dailyPack: {
        ...DEFAULT_SETTINGS.dailyPack,
        ...parsed.dailyPack,
      },
      sources: {
        ...DEFAULT_SETTINGS.sources,
        ...parsed.sources,
        customRss: parsed.sources?.customRss ?? [...DEFAULT_SETTINGS.sources.customRss],
        favoriteArtists:
          parsed.sources?.favoriteArtists ?? [...DEFAULT_SETTINGS.sources.favoriteArtists],
      },
      explanationLanguage: parsed.explanationLanguage ?? DEFAULT_SETTINGS.explanationLanguage,
      gemini: {
        ...DEFAULT_SETTINGS.gemini,
        ...parsed.gemini,
        priceTableUsd: parsed.gemini?.priceTableUsd ?? { ...DEFAULT_SETTINGS.gemini.priceTableUsd },
      },
    };
    const validated = AppSettingsSchema.safeParse(merged);
    return validated.success ? validated.data : structuredClone(DEFAULT_SETTINGS);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function getPublicSettings(db: DatabaseSync, geminiApiKeyEnv: string): PublicSettings {
  const settings = getSettings(db);
  const { key, source } = getEffectiveApiKey(db, geminiApiKeyEnv);
  return {
    ...settings,
    gemini: {
      ...settings.gemini,
      hasApiKey: key !== null,
      apiKeySource: source,
      apiKeyPreview: key ? maskApiKey(key) : null,
    },
  };
}

export function updateSettings(
  db: DatabaseSync,
  rawPatch: unknown,
  geminiApiKeyEnv: string,
): { ok: true; settings: PublicSettings } | { ok: false; error: string } {
  const parsed = UpdateSettingsSchema.safeParse(rawPatch);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
    };
  }

  const patch = parsed.data;
  const current = getSettings(db);

  const nextGeminiPatch = patch.gemini ? { ...patch.gemini } : undefined;
  let apiKeyPatch: string | undefined;
  if (nextGeminiPatch && 'apiKey' in nextGeminiPatch) {
    apiKeyPatch = nextGeminiPatch.apiKey;
    delete nextGeminiPatch.apiKey;
  }

  const next: AppSettings = {
    level: patch.level ?? current.level,
    categories: patch.categories ?? current.categories,
    dailyPack: {
      ...current.dailyPack,
      ...patch.dailyPack,
    },
    sources: {
      ...current.sources,
      ...patch.sources,
      customRss: patch.sources?.customRss ?? current.sources.customRss,
      favoriteArtists: patch.sources?.favoriteArtists ?? current.sources.favoriteArtists,
    },
    explanationLanguage: patch.explanationLanguage ?? current.explanationLanguage,
    gemini: {
      ...current.gemini,
      ...nextGeminiPatch,
      priceTableUsd: nextGeminiPatch?.priceTableUsd ?? current.gemini.priceTableUsd,
    },
  };

  const validated = AppSettingsSchema.safeParse(next);
  if (!validated.success) {
    return {
      ok: false,
      error: validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }

  setSettingValue(db, SETTINGS_KEY, JSON.stringify(validated.data));

  if (apiKeyPatch !== undefined) {
    const trimmed = apiKeyPatch.trim();
    if (trimmed === '') {
      db.prepare('DELETE FROM settings WHERE key = ?').run(API_KEY_SETTING);
    } else {
      setSettingValue(db, API_KEY_SETTING, trimmed);
    }
  }

  return {
    ok: true,
    settings: getPublicSettings(db, geminiApiKeyEnv),
  };
}
