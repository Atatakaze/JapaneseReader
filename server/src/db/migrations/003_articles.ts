import type { AppDb } from '../app-db.js';
import type { Migration } from './001_initial.js';

export const migration003Articles: Migration = {
  id: 3,
  name: '003_articles',
  async up(db: AppDb): Promise<void> {
    await db.execMultiple(`
      CREATE TABLE IF NOT EXISTS articles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        source TEXT NOT NULL,
        url TEXT UNIQUE,
        is_ai_generated INTEGER NOT NULL DEFAULT 0,
        category TEXT NOT NULL DEFAULT 'daily-life',
        level TEXT NOT NULL DEFAULT 'N3',
        reading_time_min INTEGER NOT NULL DEFAULT 1,
        is_read INTEGER NOT NULL DEFAULT 0,
        published_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source);
      CREATE INDEX IF NOT EXISTS idx_articles_level ON articles(level);

      CREATE TABLE IF NOT EXISTS article_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        token_index INTEGER NOT NULL,
        surface TEXT NOT NULL,
        reading TEXT,
        dict_form TEXT NOT NULL,
        pos TEXT NOT NULL,
        start_offset INTEGER NOT NULL,
        end_offset INTEGER NOT NULL,
        segments_json TEXT NOT NULL,
        dict_entry_id TEXT,
        jlpt_level TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_article_tokens_article ON article_tokens(article_id, token_index);
      CREATE INDEX IF NOT EXISTS idx_article_tokens_entry ON article_tokens(dict_entry_id);

      CREATE TABLE IF NOT EXISTS article_grammar (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        grammar_point_id TEXT NOT NULL REFERENCES grammar_points(id) ON DELETE CASCADE,
        matched_text TEXT NOT NULL,
        sentence TEXT NOT NULL,
        start_offset INTEGER NOT NULL,
        end_offset INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_article_grammar_article ON article_grammar(article_id);
      CREATE INDEX IF NOT EXISTS idx_article_grammar_point ON article_grammar(grammar_point_id);

      CREATE TABLE IF NOT EXISTS saved_words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dict_entry_id TEXT,
        headword TEXT NOT NULL,
        reading TEXT NOT NULL,
        meaning TEXT NOT NULL,
        jlpt_level TEXT,
        article_id INTEGER REFERENCES articles(id) ON DELETE SET NULL,
        context_sentence TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(headword, reading)
      );

      CREATE INDEX IF NOT EXISTS idx_saved_words_created ON saved_words(created_at DESC);
    `);
  },
};
