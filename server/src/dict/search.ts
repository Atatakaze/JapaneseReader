import type { DatabaseSync } from 'node:sqlite';
import { isKanji, isRomaji, toHiragana, toKatakana } from 'wanakana';

export interface WordSense {
  pos: string[];
  glosses: string[];
}

export interface WordSearchItem {
  id: string;
  primaryKanji: string | null;
  primaryKana: string;
  common: boolean;
  jlpt: string | null;
  glossPreview: string;
}

export interface WordDetail {
  id: string;
  primaryKanji: string | null;
  primaryKana: string;
  common: boolean;
  jlpt: string | null;
  kanji: Array<{ text: string; common: boolean }>;
  kana: Array<{ text: string; common: boolean }>;
  senses: WordSense[];
  jishoUrl: string;
  weblioUrl: string;
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}

export interface KanjiItem {
  literal: string;
  meanings: string[];
  onReadings: string[];
  kunReadings: string[];
  grade: number | null;
  strokeCount: number | null;
  jlpt: number | null;
  frequency: number | null;
}

export interface KanjiDetail extends KanjiItem {
  jishoUrl: string;
  examples: Array<{ articleId: number; articleTitle: string; sentence: string }>;
}

interface DictEntryRow {
  id: string;
  primary_kanji: string | null;
  primary_kana: string;
  common: number;
  jlpt: string | null;
  kanji_json: string;
  kana_json: string;
  senses_json: string;
  gloss_text: string;
}

interface DictKanjiRow {
  literal: string;
  meanings_json: string;
  on_readings_json: string;
  kun_readings_json: string;
  grade: number | null;
  stroke_count: number | null;
  jlpt: number | null;
  frequency: number | null;
}

function mapWordItem(row: DictEntryRow): WordSearchItem {
  return {
    id: row.id,
    primaryKanji: row.primary_kanji ?? null,
    primaryKana: row.primary_kana,
    common: Boolean(row.common),
    jlpt: row.jlpt ?? null,
    glossPreview: row.gloss_text,
  };
}

function mapKanjiRow(row: DictKanjiRow): KanjiItem {
  return {
    literal: row.literal,
    meanings: JSON.parse(row.meanings_json) as string[],
    onReadings: JSON.parse(row.on_readings_json) as string[],
    kunReadings: JSON.parse(row.kun_readings_json) as string[],
    grade: row.grade ?? null,
    strokeCount: row.stroke_count ?? null,
    jlpt: row.jlpt ?? null,
    frequency: row.frequency ?? null,
  };
}

function sanitizeFtsQuery(input: string): string {
  const words = input
    .trim()
    .replace(/["*^():-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) {
    return '';
  }
  return words.map((w) => `"${w}"*`).join(' ');
}

export function searchWords(dictDb: DatabaseSync, query: string, limit = 30): WordSearchItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const results: WordSearchItem[] = [];
  const seen = new Set<string>();
  const pushRows = (rows: DictEntryRow[]) => {
    for (const row of rows) {
      if (seen.has(row.id)) {
        continue;
      }
      seen.add(row.id);
      results.push(mapWordItem(row));
      if (results.length >= limit) {
        return;
      }
    }
  };

  const candidates = new Set<string>([trimmed]);
  if (isRomaji(trimmed)) {
    const hira = toHiragana(trimmed);
    const kata = toKatakana(trimmed);
    if (hira) candidates.add(hira);
    if (kata) candidates.add(kata);
  }

  // 1. Exact kanji/kana matches
  for (const term of candidates) {
    if (results.length >= limit) break;
    const exactRows = dictDb
      .prepare(
        `SELECT DISTINCT e.*
         FROM dict_entry_readings r
         JOIN dict_entries e ON e.id = r.entry_id
         WHERE r.text = ?
         ORDER BY e.common DESC, LENGTH(e.primary_kana) ASC
         LIMIT ?`,
      )
      .all(term, limit) as unknown as DictEntryRow[];
    pushRows(exactRows);
  }

  // 2. Prefix kanji/kana matches
  for (const term of candidates) {
    if (results.length >= limit) break;
    const prefixRows = dictDb
      .prepare(
        `SELECT DISTINCT e.*
         FROM dict_entry_readings r
         JOIN dict_entries e ON e.id = r.entry_id
         WHERE r.text LIKE ?
         ORDER BY e.common DESC, LENGTH(r.text) ASC
         LIMIT ?`,
      )
      .all(`${term}%`, limit) as unknown as DictEntryRow[];
    pushRows(prefixRows);
  }

  // 3. FTS5 English gloss search
  if (results.length < limit) {
    const ftsQuery = sanitizeFtsQuery(trimmed);
    if (ftsQuery) {
      try {
        const ftsRows = dictDb
          .prepare(
            `SELECT e.*
             FROM dict_entries_fts f
             JOIN dict_entries e ON e.id = f.entry_id
             WHERE dict_entries_fts MATCH ?
             ORDER BY e.common DESC, bm25(dict_entries_fts) ASC
             LIMIT ?`,
          )
          .all(ftsQuery, limit) as unknown as DictEntryRow[];
        pushRows(ftsRows);
      } catch {
        // Ignore malformed FTS syntax
      }
    }
  }

  return results.slice(0, limit);
}

export function getWordById(dictDb: DatabaseSync, id: string): WordDetail | null {
  const row = dictDb
    .prepare('SELECT * FROM dict_entries WHERE id = ?')
    .get(id) as unknown as DictEntryRow | undefined;
  if (!row) {
    return null;
  }

  const headword = row.primary_kanji || row.primary_kana;
  return {
    id: row.id,
    primaryKanji: row.primary_kanji ?? null,
    primaryKana: row.primary_kana,
    common: Boolean(row.common),
    jlpt: row.jlpt ?? null,
    kanji: JSON.parse(row.kanji_json) as Array<{ text: string; common: boolean }>,
    kana: JSON.parse(row.kana_json) as Array<{ text: string; common: boolean }>,
    senses: JSON.parse(row.senses_json) as WordSense[],
    jishoUrl: `https://jisho.org/search/${encodeURIComponent(headword)}`,
    weblioUrl: `https://www.weblio.jp/content/${encodeURIComponent(headword)}`,
    examples: [],
  };
}

export function searchKanji(dictDb: DatabaseSync, query: string, limit = 30): KanjiItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  // If the query contains kanji characters, return those exact kanji first
  const kanjiChars = [...new Set([...trimmed].filter((c) => isKanji(c)))];
  if (kanjiChars.length > 0) {
    const placeholders = kanjiChars.map(() => '?').join(', ');
    const rows = dictDb
      .prepare(`SELECT * FROM dict_kanji WHERE literal IN (${placeholders})`)
      .all(...kanjiChars) as unknown as DictKanjiRow[];
    const byLiteral = new Map(rows.map((r) => [r.literal, mapKanjiRow(r)]));
    return kanjiChars
      .map((c) => byLiteral.get(c))
      .filter((item): item is KanjiItem => item !== undefined);
  }

  const like = `%${trimmed}%`;
  const hira = isRomaji(trimmed) ? toHiragana(trimmed) : trimmed;
  const kata = isRomaji(trimmed) ? toKatakana(trimmed) : trimmed;

  const rows = dictDb
    .prepare(
      `SELECT * FROM dict_kanji
       WHERE meanings_text LIKE ?
          OR kun_readings_json LIKE ?
          OR on_readings_json LIKE ?
       ORDER BY COALESCE(frequency, 99999) ASC, COALESCE(jlpt, 0) DESC
       LIMIT ?`,
    )
    .all(like, `%${hira}%`, `%${kata}%`, limit) as unknown as DictKanjiRow[];

  return rows.map(mapKanjiRow);
}

export function lookupWordByTerm(
  dictDb: DatabaseSync,
  term: string,
  reading?: string,
): WordDetail | null {
  const trimmed = term.trim();
  if (!trimmed) {
    return null;
  }

  const candidates = [trimmed];
  if (reading && reading.trim() && reading.trim() !== trimmed) {
    candidates.push(reading.trim());
  }

  for (const cand of candidates) {
    const row = dictDb
      .prepare(
        `SELECT e.id
         FROM dict_entry_readings r
         JOIN dict_entries e ON e.id = r.entry_id
         WHERE r.text = ?
         ORDER BY e.common DESC, LENGTH(e.primary_kana) ASC
         LIMIT 1`,
      )
      .get(cand) as { id: string } | undefined;

    if (row) {
      return getWordById(dictDb, row.id);
    }
  }

  return null;
}

export function getKanjiByChar(dictDb: DatabaseSync, char: string): KanjiDetail | null {
  const literal = [...char.trim()][0];
  if (!literal) {
    return null;
  }

  const row = dictDb
    .prepare('SELECT * FROM dict_kanji WHERE literal = ?')
    .get(literal) as unknown as DictKanjiRow | undefined;
  if (!row) {
    return null;
  }

  return {
    ...mapKanjiRow(row),
    jishoUrl: `https://jisho.org/search/${encodeURIComponent(literal)}%20%23kanji`,
    examples: [],
  };
}
