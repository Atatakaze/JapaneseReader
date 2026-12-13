const TOKEN_KEY = 'jr_session_token';
const GEMINI_KEY = 'jr_gemini_key';

let memoryToken: string | null = null;
let memoryGeminiKey: string | null = null;

function readSession(key: string): string | null {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string | null): void {
  try {
    if (!globalThis.sessionStorage) return;
    if (value === null) {
      globalThis.sessionStorage.removeItem(key);
    } else {
      globalThis.sessionStorage.setItem(key, value);
    }
  } catch {
    // Fallback to in-memory only (e.g. strict private browsing)
  }
}

export function getSessionToken(): string | null {
  return readSession(TOKEN_KEY) ?? memoryToken;
}

export function setSessionToken(token: string | null): void {
  memoryToken = token;
  writeSession(TOKEN_KEY, token);
}

export function getSessionGeminiKey(): string | null {
  return readSession(GEMINI_KEY) ?? memoryGeminiKey;
}

export function setSessionGeminiKey(key: string | null): void {
  memoryGeminiKey = key;
  writeSession(GEMINI_KEY, key);
}

export function clearSessionCredentials(): void {
  memoryToken = null;
  memoryGeminiKey = null;
  writeSession(TOKEN_KEY, null);
  writeSession(GEMINI_KEY, null);
}

export function buildAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getSessionToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const geminiKey = getSessionGeminiKey();
  if (geminiKey) {
    headers['X-Gemini-Key'] = geminiKey;
  }
  return headers;
}
