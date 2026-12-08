import path from 'node:path';
import 'dotenv/config';

export type CookieSecureMode = 'auto' | 'true' | 'false';

export interface AppConfig {
  port: number;
  dataDir: string;
  dbPath: string;
  dictDbPath: string;
  geminiApiKeyEnv: string;
  appPasswordEnv: string;
  trustProxy: boolean;
  cookieSecure: CookieSecureMode;
  staticDir: string;
  disableRateLimit: boolean;
  loginRateLimitMax: number;
  loginRateLimitWindowMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const defaultDataDir = path.resolve(import.meta.dirname, '../../data');
  const dataDir = path.resolve(env.DATA_DIR || defaultDataDir);
  const dbPath = env.DB_PATH || path.join(dataDir, 'app.db');
  const dictDbPath = env.DICT_DB_PATH || path.join(dataDir, 'dictionary.db');
  const defaultStaticDir = path.resolve(import.meta.dirname, '../../client/dist/client/browser');

  const cookieSecure: CookieSecureMode =
    env.COOKIE_SECURE === 'true'
      ? 'true'
      : env.COOKIE_SECURE === 'false'
        ? 'false'
        : 'auto';

  const parsedPort = Number.parseInt(env.PORT || '3000', 10);

  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
    dataDir,
    dbPath,
    dictDbPath,
    geminiApiKeyEnv: (env.GEMINI_API_KEY || '').trim(),
    appPasswordEnv: env.APP_PASSWORD || '',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    cookieSecure,
    staticDir: env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : defaultStaticDir,
    disableRateLimit: env.DISABLE_RATE_LIMIT === 'true',
    loginRateLimitMax: Number.parseInt(env.LOGIN_RATE_LIMIT_MAX || '5', 10) || 5,
    loginRateLimitWindowMs: Number.parseInt(env.LOGIN_RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000), 10) || 15 * 60 * 1000,
  };
}
