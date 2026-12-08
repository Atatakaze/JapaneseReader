import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migration001Initial, type Migration } from './migrations/001_initial.js';
import { migration002Grammar } from './migrations/002_grammar.js';
import { migration003Articles } from './migrations/003_articles.js';
import { migration004DailyPacks } from './migrations/004_daily_packs.js';
import { migration005Chat } from './migrations/005_chat.js';

const MIGRATIONS: Migration[] = [
  migration001Initial,
  migration002Grammar,
  migration003Articles,
  migration004DailyPacks,
  migration005Chat,
];

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const rows = db.prepare('SELECT id FROM _migrations').all() as Array<{ id: number }>;
  const applied = new Set(rows.map((r) => r.id));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) {
      continue;
    }

    db.exec('BEGIN');
    try {
      migration.up(db);
      db.prepare('INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)').run(
        migration.id,
        migration.name,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
