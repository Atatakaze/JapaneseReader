import type { AppConfig } from '../config.js';
import { LocalSqliteAppDb, TursoAppDb, type AppDb } from './app-db.js';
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

export async function openAppDatabase(
  config: Pick<AppConfig, 'dbPath' | 'tursoDatabaseUrl' | 'tursoAuthToken'>,
): Promise<AppDb> {
  const db: AppDb = config.tursoDatabaseUrl
    ? new TursoAppDb({
        url: config.tursoDatabaseUrl,
        authToken: config.tursoAuthToken,
      })
    : new LocalSqliteAppDb(config.dbPath);

  await runMigrations(db);
  return db;
}

export async function runMigrations(db: AppDb): Promise<void> {
  await db.execMultiple(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const rows = await db.queryAll<{ id: number }>('SELECT id FROM _migrations');
  const applied = new Set(rows.map((r) => Number(r.id)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) {
      continue;
    }

    await migration.up(db);
    await db.run('INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)', [
      migration.id,
      migration.name,
      new Date().toISOString(),
    ]);
  }
}
