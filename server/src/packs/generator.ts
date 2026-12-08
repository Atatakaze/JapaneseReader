import type { DatabaseSync } from 'node:sqlite';
import {
  createAndAnalyzeArticle,
  getArticleDetail,
  type ArticleDetail,
  type ArticleSummary,
} from '../articles/service.js';
import { searchGrammar, type GrammarPoint } from '../dict/grammar.js';
import { lookupWordByTerm } from '../dict/search.js';
import {
  BudgetExceededError,
  calculateCostUsd,
  MissingApiKeyError,
  type GeminiService,
} from '../gemini/client.js';
import { listSavedWords } from '../saved-words/service.js';
import type { AppSettings } from '../settings/schema.js';
import { getEffectiveApiKey } from '../settings/service.js';
import { fetchRealArticles } from '../sources/registry.js';
import type { FetchLike } from '../sources/types.js';
import { getUsageSummary, usdToTwd } from '../usage/service.js';

export interface PackVocabItem {
  headword: string;
  reading: string;
  meaning: string;
  dictEntryId: string | null;
  articleId: number;
  articleTitle: string;
}

export interface DailyPackDetail {
  id: number;
  packDate: string;
  level: string;
  status: string;
  warnings: string[];
  articles: ArticleSummary[];
  vocab: PackVocabItem[];
  grammar: GrammarPoint[];
  createdAt: string;
  updatedAt: string;
}

export interface PackEstimate {
  model: string;
  realCount: number;
  llmCount: number;
  vocabCount: number;
  grammarCount: number;
  plannedGeminiCalls: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTokens: number;
  estimatedCostUsd: number;
  estimatedCostTwd: number;
  monthCostTwd: number;
  monthlyBudgetTwd: number;
  estimatedRemainingCreditTwd: number;
  withinBudget: boolean;
  hasApiKey: boolean;
}

export interface PackProgressEvent {
  step: string;
  status: 'running' | 'done' | 'warning';
  message: string;
  progress: number;
}

interface GeneratedArticlePayload {
  title: string;
  body: string;
  category: string;
  level: string;
  targetVocab?: Array<{ word: string; reading: string; meaning: string }>;
  targetGrammar?: string[];
}

export function getLocalDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function estimatePackGeneration(
  appDb: DatabaseSync,
  settings: AppSettings,
  geminiApiKeyEnv: string,
  overrides?: { realCount?: number; llmCount?: number },
): PackEstimate {
  const realCount = overrides?.realCount ?? settings.dailyPack.realCount;
  const llmCount = overrides?.llmCount ?? settings.dailyPack.llmCount;
  const vocabCount = settings.dailyPack.vocabCount;
  const grammarCount = settings.dailyPack.grammarCount;

  // Each LLM article ~ 900 input + 1400 output tokens
  // Each grammar-detection call ~ 1200 input + 350 output tokens
  const totalArticles = realCount + llmCount;
  const plannedGeminiCalls = llmCount + (llmCount > 0 ? totalArticles : 0);
  const estimatedInputTokens = llmCount * 900 + (llmCount > 0 ? totalArticles * 1200 : 0);
  const estimatedOutputTokens = llmCount * 1400 + (llmCount > 0 ? totalArticles * 350 : 0);
  const estimatedTokens = estimatedInputTokens + estimatedOutputTokens;

  const estimatedCostUsd = calculateCostUsd(
    settings.gemini.model,
    estimatedInputTokens,
    estimatedOutputTokens,
    0,
    settings,
  );
  const estimatedCostTwd = usdToTwd(estimatedCostUsd, settings.gemini.usdToTwd);
  const usage = getUsageSummary(appDb, settings);
  const withinBudget =
    settings.gemini.monthlyBudgetTwd <= 0 ||
    usage.monthCostTwd + estimatedCostTwd <= settings.gemini.monthlyBudgetTwd;
  const { key } = getEffectiveApiKey(appDb, geminiApiKeyEnv);

  return {
    model: settings.gemini.model,
    realCount,
    llmCount,
    vocabCount,
    grammarCount,
    plannedGeminiCalls,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedTokens,
    estimatedCostUsd,
    estimatedCostTwd,
    monthCostTwd: usage.monthCostTwd,
    monthlyBudgetTwd: settings.gemini.monthlyBudgetTwd,
    estimatedRemainingCreditTwd: usage.estimatedRemainingCreditTwd,
    withinBudget,
    hasApiKey: key !== null,
  };
}

export function getPackByDate(appDb: DatabaseSync, packDate: string): DailyPackDetail | null {
  const row = appDb
    .prepare('SELECT * FROM daily_packs WHERE pack_date = ?')
    .get(packDate) as
    | {
        id: number;
        pack_date: string;
        level: string;
        status: string;
        warnings_json: string;
        vocab_json: string;
        grammar_json: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    return null;
  }

  const articleRows = appDb
    .prepare(
      `SELECT a.*
       FROM daily_pack_articles dpa
       JOIN articles a ON a.id = dpa.article_id
       WHERE dpa.pack_id = ?
       ORDER BY dpa.position ASC`,
    )
    .all(row.id) as Array<{
    id: number;
    title: string;
    source: string;
    url: string | null;
    is_ai_generated: number;
    category: string;
    level: string;
    reading_time_min: number;
    is_read: number;
    published_at: string | null;
    created_at: string;
  }>;

  return {
    id: Number(row.id),
    packDate: row.pack_date,
    level: row.level,
    status: row.status,
    warnings: JSON.parse(row.warnings_json) as string[],
    articles: articleRows.map((a) => ({
      id: Number(a.id),
      title: a.title,
      source: a.source,
      url: a.url ?? null,
      isAiGenerated: Boolean(a.is_ai_generated),
      category: a.category,
      level: a.level,
      readingTimeMin: Number(a.reading_time_min),
      isRead: Boolean(a.is_read),
      publishedAt: a.published_at ?? null,
      createdAt: a.created_at,
    })),
    vocab: JSON.parse(row.vocab_json) as PackVocabItem[],
    grammar: JSON.parse(row.grammar_json) as GrammarPoint[],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ARTICLE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    body: { type: 'string' },
    category: { type: 'string' },
    level: { type: 'string' },
    targetVocab: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          reading: { type: 'string' },
          meaning: { type: 'string' },
        },
        required: ['word', 'reading', 'meaning'],
      },
    },
    targetGrammar: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['title', 'body', 'category', 'level'],
};

function selectPackVocabulary(
  articles: ArticleDetail[],
  dictDb: DatabaseSync | null,
  llmVocabHints: Array<{ word: string; reading: string; meaning: string; articleId: number; articleTitle: string }>,
  limit: number,
): PackVocabItem[] {
  const picked: PackVocabItem[] = [];
  const seen = new Set<string>();

  // 1. Prioritize LLM target vocabulary hints first
  for (const hint of llmVocabHints) {
    if (picked.length >= limit) break;
    const key = hint.word.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const dictHit = dictDb ? lookupWordByTerm(dictDb, key, hint.reading) : null;
    picked.push({
      headword: key,
      reading: hint.reading || dictHit?.primaryKana || key,
      meaning:
        hint.meaning ||
        dictHit?.senses
          .slice(0, 2)
          .map((s) => s.glosses.join(', '))
          .join(' / ') ||
        '',
      dictEntryId: dictHit?.id ?? null,
      articleId: hint.articleId,
      articleTitle: hint.articleTitle,
    });
  }

  // 2. Fill remaining slots from tokenized nouns/verbs/adjectives containing kanji
  const kanjiRe = /[\u4E00-\u9FFF]/;
  for (const art of articles) {
    for (const tok of art.tokens) {
      if (picked.length >= limit) break;
      if (!['名詞', '動詞', '形容詞'].includes(tok.pos)) continue;
      if (!kanjiRe.test(tok.dictForm) || tok.dictForm.length < 2) continue;
      if (seen.has(tok.dictForm)) continue;

      const dictHit = dictDb ? lookupWordByTerm(dictDb, tok.dictForm, tok.reading ?? undefined) : null;
      const meaning =
        dictHit?.senses
          .slice(0, 2)
          .map((s) => s.glosses.join(', '))
          .join(' / ') || '';

      seen.add(tok.dictForm);
      picked.push({
        headword: tok.dictForm,
        reading: dictHit?.primaryKana || tok.reading || tok.dictForm,
        meaning: meaning || '(tap in Reader for Jisho/Weblio)',
        dictEntryId: dictHit?.id ?? tok.dictEntryId,
        articleId: art.id,
        articleTitle: art.title,
      });
    }
  }

  return picked.slice(0, limit);
}

function selectPackGrammar(
  appDb: DatabaseSync,
  articles: ArticleDetail[],
  level: string,
  limit: number,
): GrammarPoint[] {
  const picked: GrammarPoint[] = [];
  const seen = new Set<string>();

  for (const art of articles) {
    for (const gm of art.grammar) {
      if (picked.length >= limit) break;
      if (seen.has(gm.grammarPointId)) continue;
      seen.add(gm.grammarPointId);
      picked.push({
        id: gm.grammarPointId,
        pattern: gm.pattern,
        reading: gm.reading,
        level: gm.level,
        meaning: gm.meaning,
        formation: gm.formation,
        note: gm.note,
        exampleJp: gm.sentence || gm.exampleJp,
        exampleEn: gm.exampleEn,
        detailedExplanation: null,
      });
    }
  }

  if (picked.length < limit) {
    const levelPool = searchGrammar(appDb, '', level, 20);
    for (const gp of levelPool) {
      if (picked.length >= limit) break;
      if (seen.has(gp.id)) continue;
      seen.add(gp.id);
      picked.push(gp);
    }
  }

  return picked.slice(0, limit);
}

export async function generateDailyPack(
  appDb: DatabaseSync,
  dictDb: DatabaseSync | null,
  gemini: GeminiService,
  settings: AppSettings,
  options: {
    packDate?: string;
    mode?: 'replace' | 'add-one';
    fetchImpl?: FetchLike;
    onProgress?: (ev: PackProgressEvent) => void;
  } = {},
): Promise<DailyPackDetail> {
  const packDate = options.packDate ?? getLocalDateString();
  const mode = options.mode ?? 'replace';
  const emit = (ev: PackProgressEvent) => options.onProgress?.(ev);

  const realTarget = mode === 'add-one' ? 0 : settings.dailyPack.realCount;
  const llmTarget = mode === 'add-one' ? 1 : settings.dailyPack.llmCount;

  const existingPack = mode === 'add-one' ? getPackByDate(appDb, packDate) : null;
  const collectedArticles: ArticleDetail[] = [];

  if (existingPack) {
    for (const a of existingPack.articles) {
      const detail = getArticleDetail(appDb, a.id);
      if (detail) collectedArticles.push(detail);
    }
  }

  const warnings: string[] = existingPack ? [...existingPack.warnings] : [];
  const llmVocabHints: Array<{
    word: string;
    reading: string;
    meaning: string;
    articleId: number;
    articleTitle: string;
  }> = [];

  // Step 1: Fetch real articles (0 Gemini cost)
  if (realTarget > 0) {
    emit({
      step: 'real',
      status: 'running',
      message: `Fetching ${realTarget} real article(s) from enabled sources...`,
      progress: 15,
    });
    const realResult = await fetchRealArticles(appDb, dictDb, settings, {
      count: realTarget,
      fetchImpl: options.fetchImpl,
      politeDelayMs: options.fetchImpl ? 0 : 300,
      onStep: (message) =>
        emit({ step: 'real', status: 'running', message, progress: 25 }),
    });
    collectedArticles.push(...realResult.articles);
    warnings.push(...realResult.warnings);
    emit({
      step: 'real',
      status: realResult.warnings.length > 0 ? 'warning' : 'done',
      message: `Fetched ${realResult.articles.length} real article(s).`,
      progress: 35,
    });
  }

  // Step 2: Generate LLM articles with Gemini
  if (llmTarget > 0) {
    const recentSaved = listSavedWords(appDb)
      .slice(0, 5)
      .map((w) => `${w.headword} (${w.reading})`);
    const grammarHints = searchGrammar(appDb, '', settings.level, 6).map((g) => g.pattern);

    for (let i = 0; i < llmTarget; i += 1) {
      const category = settings.categories[i % settings.categories.length] || 'daily-life';
      const pct = Math.round(40 + ((i + 0.5) / llmTarget) * 40);
      emit({
        step: `llm-${i + 1}`,
        status: 'running',
        message: `Writing AI article ${i + 1}/${llmTarget} (${settings.level}, ${category})...`,
        progress: pct,
      });

      const prompt = [
        `Write a natural Japanese reading practice article at JLPT ${settings.level} level.`,
        `Topic category: ${category}.`,
        `Length: 3 to 4 paragraphs (roughly 350-550 Japanese characters).`,
        `Write natural Japanese without inline furigana parentheses.`,
        recentSaved.length > 0
          ? `Naturally weave in 1-2 of these review words if they fit: ${recentSaved.join(', ')}.`
          : '',
        grammarHints.length > 0
          ? `Include 1-2 grammar patterns at ${settings.level} level (for example: ${grammarHints.slice(0, 4).join(', ')}).`
          : '',
        `Return JSON with title, body, category, level, targetVocab (up to 5 key words with word, reading in hiragana, concise English meaning), and targetGrammar (list of patterns used).`,
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const { data } = await gemini.generateJson<GeneratedArticlePayload>({
          purpose: 'generate_article',
          systemInstruction:
            'You are a native Japanese editor creating clear, engaging JLPT reading practice articles. Always return valid JSON matching the requested schema.',
          input: prompt,
          jsonSchema: ARTICLE_JSON_SCHEMA,
          estimatedInputTokens: 900,
          estimatedOutputTokens: 1400,
        });

        const saved = await createAndAnalyzeArticle(appDb, dictDb, {
          title: data.title || `${settings.level} ${category} reading`,
          body: data.body,
          source: 'gemini',
          url: null,
          isAiGenerated: true,
          category: data.category || category,
          level: settings.level,
        });

        collectedArticles.push(saved);
        for (const v of data.targetVocab || []) {
          llmVocabHints.push({
            word: v.word,
            reading: v.reading,
            meaning: v.meaning,
            articleId: saved.id,
            articleTitle: saved.title,
          });
        }

        emit({
          step: `llm-${i + 1}`,
          status: 'done',
          message: `Created "${saved.title}".`,
          progress: Math.round(40 + ((i + 1) / llmTarget) * 40),
        });
      } catch (err) {
        if (err instanceof BudgetExceededError || err instanceof MissingApiKeyError) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`AI article ${i + 1}: ${msg}`);
        emit({
          step: `llm-${i + 1}`,
          status: 'warning',
          message: `Skipped AI article ${i + 1}: ${msg}`,
          progress: Math.round(40 + ((i + 1) / llmTarget) * 40),
        });
      }
    }
  }

  // Step 3: Select vocabulary & grammar and save pack
  emit({
    step: 'assemble',
    status: 'running',
    message: 'Selecting vocabulary and grammar points...',
    progress: 90,
  });

  const vocab = selectPackVocabulary(
    collectedArticles,
    dictDb,
    llmVocabHints,
    settings.dailyPack.vocabCount,
  );
  const grammar = selectPackGrammar(
    appDb,
    collectedArticles,
    settings.level,
    settings.dailyPack.grammarCount,
  );

  const nowIso = new Date().toISOString();
  const status = warnings.length > 0 && collectedArticles.length === 0 ? 'failed' : 'complete';

  appDb.exec('BEGIN');
  try {
    appDb
      .prepare(
        `INSERT INTO daily_packs (
           pack_date, level, status, warnings_json, vocab_json, grammar_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(pack_date) DO UPDATE SET
           level = excluded.level,
           status = excluded.status,
           warnings_json = excluded.warnings_json,
           vocab_json = excluded.vocab_json,
           grammar_json = excluded.grammar_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        packDate,
        settings.level,
        status,
        JSON.stringify(warnings),
        JSON.stringify(vocab),
        JSON.stringify(grammar),
        nowIso,
        nowIso,
      );

    const packRow = appDb
      .prepare('SELECT id FROM daily_packs WHERE pack_date = ?')
      .get(packDate) as { id: number };
    const packId = Number(packRow.id);

    appDb.prepare('DELETE FROM daily_pack_articles WHERE pack_id = ?').run(packId);
    const linkStmt = appDb.prepare(
      'INSERT INTO daily_pack_articles (pack_id, article_id, position) VALUES (?, ?, ?)',
    );
    collectedArticles.forEach((art, idx) => {
      linkStmt.run(packId, art.id, idx);
    });

    appDb.exec('COMMIT');
  } catch (err) {
    appDb.exec('ROLLBACK');
    throw err;
  }

  emit({ step: 'assemble', status: 'done', message: 'Daily pack ready!', progress: 100 });

  const finalPack = getPackByDate(appDb, packDate);
  if (!finalPack) {
    throw new Error('Failed to load generated daily pack');
  }
  return finalPack;
}
