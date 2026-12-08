import type { DatabaseSync } from 'node:sqlite';

export interface SavedWord {
  id: number;
  dictEntryId: string | null;
  headword: string;
  reading: string;
  meaning: string;
  jlptLevel: string | null;
  articleId: number | null;
  contextSentence: string | null;
  createdAt: string;
}

export interface SaveWordInput {
  dictEntryId?: string | null;
  headword: string;
  reading: string;
  meaning: string;
  jlptLevel?: string | null;
  articleId?: number | null;
  contextSentence?: string | null;
}

interface SavedWordRow {
  id: number;
  dict_entry_id: string | null;
  headword: string;
  reading: string;
  meaning: string;
  jlpt_level: string | null;
  article_id: number | null;
  context_sentence: string | null;
  created_at: string;
}

function mapRow(row: SavedWordRow): SavedWord {
  return {
    id: Number(row.id),
    dictEntryId: row.dict_entry_id ?? null,
    headword: row.headword,
    reading: row.reading,
    meaning: row.meaning,
    jlptLevel: row.jlpt_level ?? null,
    articleId: row.article_id !== null ? Number(row.article_id) : null,
    contextSentence: row.context_sentence ?? null,
    createdAt: row.created_at,
  };
}

export function listSavedWords(appDb: DatabaseSync): SavedWord[] {
  const rows = appDb
    .prepare('SELECT * FROM saved_words ORDER BY created_at DESC, id DESC')
    .all() as unknown as SavedWordRow[];
  return rows.map(mapRow);
}

export function saveWord(appDb: DatabaseSync, input: SaveWordInput): SavedWord {
  const nowIso = new Date().toISOString();
  const headword = input.headword.trim();
  const reading = input.reading.trim();
  const meaning = input.meaning.trim();

  appDb
    .prepare(
      `INSERT INTO saved_words (
         dict_entry_id, headword, reading, meaning, jlpt_level, article_id, context_sentence, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(headword, reading) DO UPDATE SET
         dict_entry_id = COALESCE(excluded.dict_entry_id, saved_words.dict_entry_id),
         meaning = excluded.meaning,
         jlpt_level = COALESCE(excluded.jlpt_level, saved_words.jlpt_level),
         article_id = COALESCE(excluded.article_id, saved_words.article_id),
         context_sentence = COALESCE(excluded.context_sentence, saved_words.context_sentence)`,
    )
    .run(
      input.dictEntryId ?? null,
      headword,
      reading,
      meaning,
      input.jlptLevel ?? null,
      input.articleId ?? null,
      input.contextSentence ?? null,
      nowIso,
    );

  const row = appDb
    .prepare('SELECT * FROM saved_words WHERE headword = ? AND reading = ?')
    .get(headword, reading) as unknown as SavedWordRow;

  return mapRow(row);
}

export function deleteSavedWord(appDb: DatabaseSync, id: number): boolean {
  const res = appDb.prepare('DELETE FROM saved_words WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

function escapeCsvCell(value: string | null | undefined): string {
  const str = value ?? '';
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportSavedWordsCsv(appDb: DatabaseSync): string {
  const words = listSavedWords(appDb);
  const header = 'headword,reading,meaning,jlpt_level,context_sentence,created_at';
  const lines = words.map((w) =>
    [
      escapeCsvCell(w.headword),
      escapeCsvCell(w.reading),
      escapeCsvCell(w.meaning),
      escapeCsvCell(w.jlptLevel),
      escapeCsvCell(w.contextSentence),
      escapeCsvCell(w.createdAt),
    ].join(','),
  );
  // Prefix UTF-8 BOM so Excel / Anki display Japanese cleanly
  return `\uFEFF${header}\r\n${lines.join('\r\n')}\r\n`;
}
