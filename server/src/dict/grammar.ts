import fs from 'node:fs';
import path from 'node:path';
import { isRomaji, toHiragana } from 'wanakana';
import type { AppDb, SqlStatement } from '../db/app-db.js';

const GRAMMAR_SEED_VERSION_KEY = 'grammar_seed_version';
const GRAMMAR_SEED_VERSION = 'v1-65';

export interface GrammarSeedItem {
  id: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  exampleJp: string;
  exampleEn: string;
}

export interface GrammarPoint {
  id: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  exampleJp: string;
  exampleEn: string;
  detailedExplanation: string | null;
}

export interface GrammarDetail extends GrammarPoint {
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}

interface GrammarRow {
  id: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  example_jp: string;
  example_en: string;
  detailed_explanation: string | null;
}

function mapRow(row: GrammarRow): GrammarPoint {
  return {
    id: row.id,
    pattern: row.pattern,
    reading: row.reading,
    level: row.level,
    meaning: row.meaning,
    formation: row.formation,
    note: row.note,
    exampleJp: row.example_jp,
    exampleEn: row.example_en,
    detailedExplanation: row.detailed_explanation ?? null,
  };
}

export function resolveGrammarSeedPath(): string {
  return path.resolve(import.meta.dirname, '../../data/grammar-seed.json');
}

export async function seedGrammarPoints(
  db: AppDb,
  seedPath = resolveGrammarSeedPath(),
): Promise<number> {
  const existingVer = await db.queryOne<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    [GRAMMAR_SEED_VERSION_KEY],
  );
  if (existingVer?.value === GRAMMAR_SEED_VERSION) {
    return getGrammarCount(db);
  }

  const raw = fs.readFileSync(seedPath, 'utf8');
  const items = JSON.parse(raw) as GrammarSeedItem[];
  const nowIso = new Date().toISOString();

  const upsertSql = `
    INSERT INTO grammar_points (
      id, pattern, reading, level, meaning, formation, note, example_jp, example_en, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      pattern = excluded.pattern,
      reading = excluded.reading,
      level = excluded.level,
      meaning = excluded.meaning,
      formation = excluded.formation,
      note = excluded.note,
      example_jp = excluded.example_jp,
      example_en = excluded.example_en,
      updated_at = excluded.updated_at
  `;

  const statements: SqlStatement[] = items.map((item) => ({
    sql: upsertSql,
    args: [
      item.id,
      item.pattern,
      item.reading,
      item.level,
      item.meaning,
      item.formation,
      item.note,
      item.exampleJp,
      item.exampleEn,
      nowIso,
    ],
  }));

  statements.push({
    sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    args: [GRAMMAR_SEED_VERSION_KEY, GRAMMAR_SEED_VERSION, nowIso],
  });

  await db.batch(statements);
  return items.length;
}

export async function getGrammarCount(db: AppDb): Promise<number> {
  const row = await db.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM grammar_points');
  return Number(row?.count || 0);
}

export async function searchGrammar(
  db: AppDb,
  query: string,
  level?: string,
  limit = 40,
): Promise<GrammarPoint[]> {
  const trimmed = query.trim();
  const normalizedLevel = level && /^N[1-5]$/.test(level) ? level : null;

  if (!trimmed) {
    const sql = normalizedLevel
      ? 'SELECT * FROM grammar_points WHERE level = ? ORDER BY level DESC, reading ASC LIMIT ?'
      : 'SELECT * FROM grammar_points ORDER BY level DESC, reading ASC LIMIT ?';
    const rows = normalizedLevel
      ? await db.queryAll<GrammarRow>(sql, [normalizedLevel, limit])
      : await db.queryAll<GrammarRow>(sql, [limit]);
    return rows.map(mapRow);
  }

  const like = `%${trimmed}%`;
  const kanaQuery = isRomaji(trimmed) ? toHiragana(trimmed) : null;
  const kanaLike = kanaQuery ? `%${kanaQuery}%` : like;

  const params: Array<string | number> = [like, like, kanaLike, like, like];
  let where =
    '(pattern LIKE ? OR reading LIKE ? OR reading LIKE ? OR meaning LIKE ? OR note LIKE ?)';

  if (normalizedLevel) {
    where += ' AND level = ?';
    params.push(normalizedLevel);
  }

  const rows = await db.queryAll<GrammarRow>(
    `SELECT * FROM grammar_points
     WHERE ${where}
     ORDER BY
       CASE WHEN reading = ? OR pattern LIKE ? THEN 0 ELSE 1 END,
       level DESC,
       reading ASC
     LIMIT ?`,
    [...params, kanaQuery || trimmed, `%${kanaQuery || trimmed}%`, limit],
  );

  return rows.map(mapRow);
}

export async function getGrammarById(db: AppDb, id: string): Promise<GrammarDetail | null> {
  const row = await db.queryOne<GrammarRow>('SELECT * FROM grammar_points WHERE id = ?', [id]);
  if (!row) {
    return null;
  }

  const exampleRows = await db.queryAll<{
    article_id: number;
    article_title: string;
    sentence: string;
  }>(
    `SELECT ag.article_id, a.title AS article_title, ag.sentence
     FROM article_grammar ag
     JOIN articles a ON a.id = ag.article_id
     WHERE ag.grammar_point_id = ?
     ORDER BY ag.id DESC
     LIMIT 10`,
    [id],
  );

  return {
    ...mapRow(row),
    examples: exampleRows.map((e) => ({
      articleId: Number(e.article_id),
      articleTitle: e.article_title,
      sentence: e.sentence,
    })),
  };
}
