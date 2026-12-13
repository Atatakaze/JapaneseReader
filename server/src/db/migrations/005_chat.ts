import type { AppDb } from '../app-db.js';
import type { Migration } from './001_initial.js';

export const migration005Chat: Migration = {
  id: 5,
  name: '005_chat',
  async up(db: AppDb): Promise<void> {
    await db.execMultiple(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        attached_sentence TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chat_messages_article ON chat_messages(article_id, id);
    `);
  },
};
