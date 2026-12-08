import type { DatabaseSync } from 'node:sqlite';

const HEALTH_KEY = 'source_health';

export interface SourceHealthEntry {
  status: 'ok' | 'warning' | 'unknown';
  lastCheckedAt: string | null;
  lastError: string | null;
  itemCount: number;
}

export type SourceHealthMap = Record<string, SourceHealthEntry>;

export function getSourceHealthMap(db: DatabaseSync): SourceHealthMap {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(HEALTH_KEY) as { value: string } | undefined;

  if (!row) {
    return {};
  }

  try {
    return JSON.parse(row.value) as SourceHealthMap;
  } catch {
    return {};
  }
}

export function recordSourceHealth(
  db: DatabaseSync,
  sourceId: string,
  entry: Omit<SourceHealthEntry, 'lastCheckedAt'>,
): SourceHealthEntry {
  const map = getSourceHealthMap(db);
  const full: SourceHealthEntry = {
    ...entry,
    lastCheckedAt: new Date().toISOString(),
  };
  map[sourceId] = full;

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(HEALTH_KEY, JSON.stringify(map), nowIso);

  return full;
}
