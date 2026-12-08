import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { isRomaji, toHiragana } from 'wanakana';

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
  // Works from both server/src/dict/ and server/dist/dict/
  return path.resolve(import.meta.dirname, '../../data/grammar-seed.json');
}

export function seedGrammarPoints(db: DatabaseSync, seedPath = resolveGrammarSeedPath()): number {
  const raw = fs.readFileSync(seedPath, 'utf8');
  const items = JSON.parse(raw) as GrammarSeedItem[];
  const nowIso = new Date().toISOString();

  const stmt = db.prepare(`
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
  `);

  db.exec('BEGIN');
  try {
    for (const item of items) {
      stmt.run(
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
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return items.length;
}

export function getGrammarCount(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM grammar_points').get() as { count: number };
  return Number(row.count || 0);
}

export function searchGrammar(
  db: DatabaseSync,
  query: string,
  level?: string,
  limit = 40,
): GrammarPoint[] {
  const trimmed = query.trim();
  const normalizedLevel = level && /^N[1-5]$/.test(level) ? level : null;

  if (!trimmed) {
    const sql = normalizedLevel
      ? 'SELECT * FROM grammar_points WHERE level = ? ORDER BY level DESC, reading ASC LIMIT ?'
      : 'SELECT * FROM grammar_points ORDER BY level DESC, reading ASC LIMIT ?';
    const rows = (
      normalizedLevel
        ? db.prepare(sql).all(normalizedLevel, limit)
        : db.prepare(sql).all(limit)
    ) as unknown as GrammarRow[];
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
  params.push(limit);

  const rows = db
    .prepare(
      `SELECT * FROM grammar_points
       WHERE ${where}
       ORDER BY
         CASE WHEN reading = ? OR pattern LIKE ? THEN 0 ELSE 1 END,
         level DESC,
         reading ASC
       LIMIT ?`,
    )
    .all(
      ...params.slice(0, -1),
      kanaQuery || trimmed,
      `%${kanaQuery || trimmed}%`,
      limit,
    ) as unknown as GrammarRow[];

  return rows.map(mapRow);
}

export function getGrammarById(db: DatabaseSync, id: string): GrammarDetail | null {
  const row = db
    .prepare('SELECT * FROM grammar_points WHERE id = ?')
    .get(id) as unknown as GrammarRow | undefined;
  if (!row) {
    return null;
  }

  const exampleRows = db
    .prepare(
      `SELECT ag.article_id, a.title AS article_title, ag.sentence
       FROM article_grammar ag
       JOIN articles a ON a.id = ag.article_id
       WHERE ag.grammar_point_id = ?
       ORDER BY ag.id DESC
       LIMIT 10`,
    )
    .all(id) as Array<{ article_id: number; article_title: string; sentence: string }>;

  return {
    ...mapRow(row),
    examples: exampleRows.map((e) => ({
      articleId: Number(e.article_id),
      articleTitle: e.article_title,
      sentence: e.sentence,
    })),
  };
}
