import type { AppDb } from '../db/app-db.js';

const HEALTH_KEY = 'source_health';

export interface SourceHealthEntry {
  status: 'ok' | 'warning' | 'unknown';
  lastCheckedAt: string | null;
  lastError: string | null;
  itemCount: number;
}

export type SourceHealthMap = Record<string, SourceHealthEntry>;

export async function getSourceHealthMap(db: AppDb): Promise<SourceHealthMap> {
  const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
    HEALTH_KEY,
  ]);

  if (!row) {
    return {};
  }

  try {
    return JSON.parse(row.value) as SourceHealthMap;
  } catch {
    return {};
  }
}

export async function recordSourceHealth(
  db: AppDb,
  sourceId: string,
  entry: Omit<SourceHealthEntry, 'lastCheckedAt'>,
): Promise<SourceHealthEntry> {
  const map = await getSourceHealthMap(db);
  const full: SourceHealthEntry = {
    ...entry,
    lastCheckedAt: new Date().toISOString(),
  };
  map[sourceId] = full;

  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [HEALTH_KEY, JSON.stringify(map), nowIso],
  );

  return full;
}
