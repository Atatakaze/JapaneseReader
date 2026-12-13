import type { AppDb } from '../app-db.js';
import type { Migration } from './001_initial.js';

export const migration004DailyPacks: Migration = {
  id: 4,
  name: '004_daily_packs',
  async up(db: AppDb): Promise<void> {
    await db.execMultiple(`
      CREATE TABLE IF NOT EXISTS daily_packs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pack_date TEXT NOT NULL UNIQUE,
        level TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'complete',
        warnings_json TEXT NOT NULL DEFAULT '[]',
        vocab_json TEXT NOT NULL DEFAULT '[]',
        grammar_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_daily_packs_date ON daily_packs(pack_date DESC);

      CREATE TABLE IF NOT EXISTS daily_pack_articles (
        pack_id INTEGER NOT NULL REFERENCES daily_packs(id) ON DELETE CASCADE,
        article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (pack_id, article_id)
      );
    `);
  },
};
