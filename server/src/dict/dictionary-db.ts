import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface DictionaryStatusInfo {
  ready: boolean;
  wordCount: number;
  kanjiCount: number;
  importedAt: string | null;
  source: string | null;
}

export function openDictionaryDb(dictDbPath: string): DatabaseSync {
  if (dictDbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dictDbPath), { recursive: true });
  }

  const db = new DatabaseSync(dictDbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  ensureDictionarySchema(db);
  return db;
}

export function ensureDictionarySchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dict_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dict_entries (
      id TEXT PRIMARY KEY,
      primary_kanji TEXT,
      primary_kana TEXT NOT NULL,
      common INTEGER NOT NULL DEFAULT 0,
      jlpt TEXT,
      kanji_json TEXT NOT NULL,
      kana_json TEXT NOT NULL,
      senses_json TEXT NOT NULL,
      gloss_text TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dict_entries_common ON dict_entries(common DESC);

    CREATE TABLE IF NOT EXISTS dict_entry_readings (
      entry_id TEXT NOT NULL,
      text TEXT NOT NULL,
      kind TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dict_readings_text ON dict_entry_readings(text);
    CREATE INDEX IF NOT EXISTS idx_dict_readings_entry ON dict_entry_readings(entry_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS dict_entries_fts USING fts5(
      entry_id UNINDEXED,
      kanji,
      kana,
      gloss
    );

    CREATE TABLE IF NOT EXISTS dict_kanji (
      literal TEXT PRIMARY KEY,
      meanings_json TEXT NOT NULL,
      on_readings_json TEXT NOT NULL,
      kun_readings_json TEXT NOT NULL,
      grade INTEGER,
      stroke_count INTEGER,
      jlpt INTEGER,
      frequency INTEGER,
      meanings_text TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dict_kanji_jlpt ON dict_kanji(jlpt);
    CREATE INDEX IF NOT EXISTS idx_dict_kanji_freq ON dict_kanji(frequency);
  `);
}

export function getDictionaryStatus(dictDb: DatabaseSync): DictionaryStatusInfo {
  const wordRow = dictDb.prepare('SELECT COUNT(*) AS count FROM dict_entries').get() as {
    count: number;
  };
  const kanjiRow = dictDb.prepare('SELECT COUNT(*) AS count FROM dict_kanji').get() as {
    count: number;
  };
  const metaRows = dictDb.prepare('SELECT key, value FROM dict_meta').all() as Array<{
    key: string;
    value: string;
  }>;

  const meta = new Map<string, string>();
  for (const r of metaRows) {
    meta.set(r.key, r.value);
  }

  const wordCount = Number(wordRow.count || 0);
  const kanjiCount = Number(kanjiRow.count || 0);

  return {
    ready: wordCount > 0,
    wordCount,
    kanjiCount,
    importedAt: meta.get('imported_at') ?? null,
    source: meta.get('source') ?? null,
  };
}
