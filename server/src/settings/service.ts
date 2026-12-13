import type { AppDb } from '../db/app-db.js';
import {
  AppSettingsSchema,
  DEFAULT_SETTINGS,
  UpdateSettingsSchema,
  type AppSettings,
  type PublicSettings,
} from './schema.js';

const SETTINGS_KEY = 'app_settings';
const API_KEY_SETTING = 'gemini_api_key';

async function getSettingValue(db: AppDb, key: string): Promise<string | null> {
  const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    key,
  ]);
  return row ? row.value : null;
}

async function setSettingValue(db: AppDb, key: string, value: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, nowIso],
  );
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) {
    return '****';
  }
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export async function getEffectiveApiKey(
  db: AppDb,
  geminiApiKeyEnv: string,
  sessionApiKey?: string,
): Promise<{ key: string | null; source: 'session' | 'settings' | 'env' | 'none' }> {
  const fromSession = (sessionApiKey || '').trim();
  if (fromSession) {
    return { key: fromSession, source: 'session' };
  }
  const stored = ((await getSettingValue(db, API_KEY_SETTING)) || '').trim();
  if (stored) {
    return { key: stored, source: 'settings' };
  }
  const envKey = geminiApiKeyEnv.trim();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  return { key: null, source: 'none' };
}

export async function getSettings(db: AppDb): Promise<AppSettings> {
  const raw = await getSettingValue(db, SETTINGS_KEY);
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

export async function getPublicSettings(
  db: AppDb,
  geminiApiKeyEnv: string,
  sessionApiKey?: string,
): Promise<PublicSettings> {
  const settings = await getSettings(db);
  const { key, source } = await getEffectiveApiKey(db, geminiApiKeyEnv, sessionApiKey);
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

export async function updateSettings(
  db: AppDb,
  rawPatch: unknown,
  geminiApiKeyEnv: string,
  sessionApiKey?: string,
): Promise<{ ok: true; settings: PublicSettings } | { ok: false; error: string }> {
  const parsed = UpdateSettingsSchema.safeParse(rawPatch);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
    };
  }

  const patch = parsed.data;
  const current = await getSettings(db);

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

  await setSettingValue(db, SETTINGS_KEY, JSON.stringify(validated.data));

  if (apiKeyPatch !== undefined) {
    const trimmed = apiKeyPatch.trim();
    if (trimmed === '') {
      await db.run('DELETE FROM settings WHERE key = ?', [API_KEY_SETTING]);
    } else {
      await setSettingValue(db, API_KEY_SETTING, trimmed);
    }
  }

  return {
    ok: true,
    settings: await getPublicSettings(db, geminiApiKeyEnv, sessionApiKey),
  };
}
