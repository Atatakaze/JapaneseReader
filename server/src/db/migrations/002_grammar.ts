import type { AppDb } from '../app-db.js';
import type { Migration } from './001_initial.js';

export const migration002Grammar: Migration = {
  id: 2,
  name: '002_grammar',
  async up(db: AppDb): Promise<void> {
    await db.execMultiple(`
      CREATE TABLE IF NOT EXISTS grammar_points (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        reading TEXT NOT NULL,
        level TEXT NOT NULL,
        meaning TEXT NOT NULL,
        formation TEXT NOT NULL,
        note TEXT NOT NULL,
        example_jp TEXT NOT NULL,
        example_en TEXT NOT NULL,
        detailed_explanation TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_grammar_points_level ON grammar_points(level);
      CREATE INDEX IF NOT EXISTS idx_grammar_points_pattern ON grammar_points(pattern);
    `);
  },
};
