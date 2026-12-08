import type { DatabaseSync } from 'node:sqlite';
import type { FuriganaSegment } from '../nlp/furigana.js';
import { tokenizeText } from '../nlp/tokenizer.js';

export interface ArticleSummary {
  id: number;
  title: string;
  source: string;
  url: string | null;
  isAiGenerated: boolean;
  category: string;
  level: string;
  readingTimeMin: number;
  isRead: boolean;
  publishedAt: string | null;
  createdAt: string;
}

export interface StoredArticleToken {
  id: number;
  tokenIndex: number;
  surface: string;
  reading: string | null;
  dictForm: string;
  pos: string;
  startOffset: number;
  endOffset: number;
  segments: FuriganaSegment[];
  dictEntryId: string | null;
  jlptLevel: string | null;
}

export interface ArticleGrammarMatch {
  id: number;
  grammarPointId: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  exampleJp: string;
  exampleEn: string;
  matchedText: string;
  sentence: string;
  startOffset: number;
  endOffset: number;
}

export interface ArticleDetail extends ArticleSummary {
  body: string;
  tokens: StoredArticleToken[];
  grammar: ArticleGrammarMatch[];
}

export interface CreateArticleInput {
  title: string;
  body: string;
  source?: string;
  url?: string | null;
  isAiGenerated?: boolean;
  category?: string;
  level?: string;
  publishedAt?: string | null;
  grammarMatches?: Array<{
    grammarPointId: string;
    matchedText: string;
    sentence: string;
    startOffset: number;
    endOffset: number;
  }>;
}

export interface ArticleListFilters {
  source?: string;
  category?: string;
  level?: string;
  isRead?: boolean;
  limit?: number;
}

interface ArticleRow {
  id: number;
  title: string;
  body: string;
  source: string;
  url: string | null;
  is_ai_generated: number;
  category: string;
  level: string;
  reading_time_min: number;
  is_read: number;
  published_at: string | null;
  created_at: string;
}

interface TokenRow {
  id: number;
  token_index: number;
  surface: string;
  reading: string | null;
  dict_form: string;
  pos: string;
  start_offset: number;
  end_offset: number;
  segments_json: string;
  dict_entry_id: string | null;
  jlpt_level: string | null;
}

interface GrammarMatchRow {
  id: number;
  grammar_point_id: string;
  pattern: string;
  reading: string;
  level: string;
  meaning: string;
  formation: string;
  note: string;
  example_jp: string;
  example_en: string;
  matched_text: string;
  sentence: string;
  start_offset: number;
  end_offset: number;
}

function mapArticleSummary(row: ArticleRow): ArticleSummary {
  return {
    id: Number(row.id),
    title: row.title,
    source: row.source,
    url: row.url ?? null,
    isAiGenerated: Boolean(row.is_ai_generated),
    category: row.category,
    level: row.level,
    readingTimeMin: Number(row.reading_time_min),
    isRead: Boolean(row.is_read),
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
  };
}

function extractSentence(body: string, startOffset: number, endOffset: number): string {
  const delimiters = /[。\n！？!?]/;
  let start = startOffset;
  while (start > 0 && !delimiters.test(body[start - 1])) {
    start -= 1;
  }
  let end = endOffset;
  while (end < body.length && !delimiters.test(body[end])) {
    end += 1;
  }
  if (end < body.length && body[end] !== '\n') {
    end += 1;
  }
  return body.slice(start, end).trim();
}

function detectSeedGrammarInText(
  appDb: DatabaseSync,
  body: string,
): Array<{
  grammarPointId: string;
  matchedText: string;
  sentence: string;
  startOffset: number;
  endOffset: number;
}> {
  const rows = appDb
    .prepare('SELECT id, pattern, reading FROM grammar_points')
    .all() as Array<{ id: string; pattern: string; reading: string }>;

  const matches: Array<{
    grammarPointId: string;
    matchedText: string;
    sentence: string;
    startOffset: number;
    endOffset: number;
  }> = [];

  for (const row of rows) {
    // Strip leading/trailing ～, parenthetical notes, and split variants by /
    const variants = row.pattern
      .replace(/（[^）]*）/g, '')
      .split('/')
      .map((part) => part.replace(/^～+|～+$/g, '').trim())
      .filter((part) => part.length >= 2 && !part.includes('～'));

    for (const variant of variants) {
      const idx = body.indexOf(variant);
      if (idx >= 0) {
        matches.push({
          grammarPointId: row.id,
          matchedText: variant,
          sentence: extractSentence(body, idx, idx + variant.length),
          startOffset: idx,
          endOffset: idx + variant.length,
        });
        break;
      }
    }
  }

  return matches.sort((a, b) => a.startOffset - b.startOffset);
}

function lookupDictEntryId(
  dictDb: DatabaseSync | null,
  dictForm: string,
  surface: string,
): { entryId: string | null; jlpt: string | null } {
  if (!dictDb) {
    return { entryId: null, jlpt: null };
  }

  const stmt = dictDb.prepare(`
    SELECT e.id, e.jlpt
    FROM dict_entry_readings r
    JOIN dict_entries e ON e.id = r.entry_id
    WHERE r.text = ?
    ORDER BY e.common DESC
    LIMIT 1
  `);

  const byDict = stmt.get(dictForm) as { id: string; jlpt: string | null } | undefined;
  if (byDict) {
    return { entryId: byDict.id, jlpt: byDict.jlpt ?? null };
  }

  if (surface !== dictForm) {
    const bySurface = stmt.get(surface) as { id: string; jlpt: string | null } | undefined;
    if (bySurface) {
      return { entryId: bySurface.id, jlpt: bySurface.jlpt ?? null };
    }
  }

  return { entryId: null, jlpt: null };
}

export async function createAndAnalyzeArticle(
  appDb: DatabaseSync,
  dictDb: DatabaseSync | null,
  input: CreateArticleInput,
): Promise<ArticleDetail> {
  const body = input.body.trim();
  const title = input.title.trim();
  const readingTimeMin = Math.max(1, Math.round(body.replace(/\s+/g, '').length / 350));
  const nowIso = new Date().toISOString();

  const tokens = await tokenizeText(body);
  const grammarMatches = input.grammarMatches ?? detectSeedGrammarInText(appDb, body);

  const tokenLinks = tokens.map((tok) => {
    if (tok.pos === '記号' || !tok.surface.trim()) {
      return { entryId: null, jlpt: null };
    }
    return lookupDictEntryId(dictDb, tok.dictForm, tok.surface);
  });

  appDb.exec('BEGIN');
  let articleId = 0;
  try {
    const res = appDb
      .prepare(
        `INSERT INTO articles (
           title, body, source, url, is_ai_generated, category, level,
           reading_time_min, is_read, published_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        title,
        body,
        input.source || 'manual',
        input.url ?? null,
        input.isAiGenerated ? 1 : 0,
        input.category || 'daily-life',
        input.level || 'N3',
        readingTimeMin,
        input.publishedAt ?? null,
        nowIso,
      );

    articleId = Number(res.lastInsertRowid);

    const insertTok = appDb.prepare(`
      INSERT INTO article_tokens (
        article_id, token_index, surface, reading, dict_form, pos,
        start_offset, end_offset, segments_json, dict_entry_id, jlpt_level
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    tokens.forEach((tok, idx) => {
      const link = tokenLinks[idx];
      insertTok.run(
        articleId,
        idx,
        tok.surface,
        tok.reading,
        tok.dictForm,
        tok.pos,
        tok.startOffset,
        tok.endOffset,
        JSON.stringify(tok.segments),
        link.entryId,
        link.jlpt,
      );
    });

    const insertGrammar = appDb.prepare(`
      INSERT INTO article_grammar (
        article_id, grammar_point_id, matched_text, sentence, start_offset, end_offset
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const gm of grammarMatches) {
      insertGrammar.run(
        articleId,
        gm.grammarPointId,
        gm.matchedText,
        gm.sentence,
        gm.startOffset,
        gm.endOffset,
      );
    }

    appDb.exec('COMMIT');
  } catch (err) {
    appDb.exec('ROLLBACK');
    throw err;
  }

  const detail = getArticleDetail(appDb, articleId);
  if (!detail) {
    throw new Error('Failed to load newly created article');
  }
  return detail;
}

export function listArticles(
  appDb: DatabaseSync,
  filters: ArticleListFilters = {},
): ArticleSummary[] {
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.source) {
    where.push('source = ?');
    params.push(filters.source);
  }
  if (filters.category) {
    where.push('category = ?');
    params.push(filters.category);
  }
  if (filters.level) {
    where.push('level = ?');
    params.push(filters.level);
  }
  if (typeof filters.isRead === 'boolean') {
    where.push('is_read = ?');
    params.push(filters.isRead ? 1 : 0);
  }

  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  params.push(limit);

  const sql = `
    SELECT * FROM articles
    ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `;

  const rows = appDb.prepare(sql).all(...params) as unknown as ArticleRow[];
  return rows.map(mapArticleSummary);
}

export function getArticleDetail(appDb: DatabaseSync, id: number): ArticleDetail | null {
  const row = appDb
    .prepare('SELECT * FROM articles WHERE id = ?')
    .get(id) as unknown as ArticleRow | undefined;

  if (!row) {
    return null;
  }

  const tokenRows = appDb
    .prepare('SELECT * FROM article_tokens WHERE article_id = ? ORDER BY token_index ASC')
    .all(id) as unknown as TokenRow[];

  const grammarRows = appDb
    .prepare(
      `SELECT
         ag.id,
         ag.grammar_point_id,
         gp.pattern,
         gp.reading,
         gp.level,
         gp.meaning,
         gp.formation,
         gp.note,
         gp.example_jp,
         gp.example_en,
         ag.matched_text,
         ag.sentence,
         ag.start_offset,
         ag.end_offset
       FROM article_grammar ag
       JOIN grammar_points gp ON gp.id = ag.grammar_point_id
       WHERE ag.article_id = ?
       ORDER BY ag.start_offset ASC`,
    )
    .all(id) as unknown as GrammarMatchRow[];

  return {
    ...mapArticleSummary(row),
    body: row.body,
    tokens: tokenRows.map((t) => ({
      id: Number(t.id),
      tokenIndex: Number(t.token_index),
      surface: t.surface,
      reading: t.reading ?? null,
      dictForm: t.dict_form,
      pos: t.pos,
      startOffset: Number(t.start_offset),
      endOffset: Number(t.end_offset),
      segments: JSON.parse(t.segments_json) as FuriganaSegment[],
      dictEntryId: t.dict_entry_id ?? null,
      jlptLevel: t.jlpt_level ?? null,
    })),
    grammar: grammarRows.map((g) => ({
      id: Number(g.id),
      grammarPointId: g.grammar_point_id,
      pattern: g.pattern,
      reading: g.reading,
      level: g.level,
      meaning: g.meaning,
      formation: g.formation,
      note: g.note,
      exampleJp: g.example_jp,
      exampleEn: g.example_en,
      matchedText: g.matched_text,
      sentence: g.sentence,
      startOffset: Number(g.start_offset),
      endOffset: Number(g.end_offset),
    })),
  };
}

export function setArticleRead(appDb: DatabaseSync, id: number, isRead: boolean): boolean {
  const res = appDb
    .prepare('UPDATE articles SET is_read = ? WHERE id = ?')
    .run(isRead ? 1 : 0, id);
  return Number(res.changes) > 0;
}

export function deleteArticle(appDb: DatabaseSync, id: number): boolean {
  const res = appDb.prepare('DELETE FROM articles WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}
