import type { DatabaseSync } from 'node:sqlite';
import type { GeminiService } from '../gemini/client.js';

export interface ChatMessage {
  id: number;
  articleId: number;
  role: 'user' | 'assistant';
  content: string;
  attachedSentence: string | null;
  createdAt: string;
}

interface ChatRow {
  id: number;
  article_id: number;
  role: 'user' | 'assistant';
  content: string;
  attached_sentence: string | null;
  created_at: string;
}

const MAX_HISTORY_TURNS = 8;

function mapRow(row: ChatRow): ChatMessage {
  return {
    id: Number(row.id),
    articleId: Number(row.article_id),
    role: row.role,
    content: row.content,
    attachedSentence: row.attached_sentence ?? null,
    createdAt: row.created_at,
  };
}

export function listChatMessages(appDb: DatabaseSync, articleId: number): ChatMessage[] {
  const rows = appDb
    .prepare('SELECT * FROM chat_messages WHERE article_id = ? ORDER BY id ASC')
    .all(articleId) as unknown as ChatRow[];
  return rows.map(mapRow);
}

export function clearChatMessages(appDb: DatabaseSync, articleId: number): void {
  appDb.prepare('DELETE FROM chat_messages WHERE article_id = ?').run(articleId);
}

export async function sendArticleChat(
  appDb: DatabaseSync,
  gemini: GeminiService,
  articleId: number,
  input: { message: string; attachedSentence?: string | null },
): Promise<{ userMessage: ChatMessage; assistantMessage: ChatMessage }> {
  const article = appDb
    .prepare('SELECT id, title, body, level, category FROM articles WHERE id = ?')
    .get(articleId) as
    | { id: number; title: string; body: string; level: string; category: string }
    | undefined;

  if (!article) {
    throw new Error('ARTICLE_NOT_FOUND');
  }

  // Cost control: send only the last N messages + article body
  const recentRows = appDb
    .prepare(
      `SELECT * FROM (
         SELECT * FROM chat_messages WHERE article_id = ? ORDER BY id DESC LIMIT ?
       ) ORDER BY id ASC`,
    )
    .all(articleId, MAX_HISTORY_TURNS) as unknown as ChatRow[];

  const historyText = recentRows
    .map((m) => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.content}`)
    .join('\n');

  const trimmedMsg = input.message.trim();
  const attached = input.attachedSentence?.trim() || null;

  const promptParts = [
    `Article Title: ${article.title} (Level: ${article.level}, Category: ${article.category})`,
    `Article Text:\n${article.body.slice(0, 3500)}`,
    historyText ? `Recent Conversation:\n${historyText}` : '',
    attached ? `Selected Sentence from Article:\n${attached}` : '',
    `Learner Question:\n${trimmedMsg}`,
  ].filter(Boolean);

  const reply = await gemini.generateText({
    purpose: 'chat',
    systemInstruction:
      'You are a concise, friendly Japanese language tutor explaining vocabulary, particles, grammar nuances, and sentences in clear English. Cite exact Japanese phrases with hiragana readings in parentheses when helpful.',
    input: promptParts.join('\n\n'),
    estimatedInputTokens: Math.max(400, Math.ceil(promptParts.join('\n').length / 2)),
    estimatedOutputTokens: 700,
  });

  const nowUser = new Date().toISOString();
  const userInsert = appDb
    .prepare(
      `INSERT INTO chat_messages (article_id, role, content, attached_sentence, created_at)
       VALUES (?, 'user', ?, ?, ?)`,
    )
    .run(articleId, trimmedMsg, attached, nowUser);

  const nowAssistant = new Date().toISOString();
  const assistantInsert = appDb
    .prepare(
      `INSERT INTO chat_messages (article_id, role, content, attached_sentence, created_at)
       VALUES (?, 'assistant', ?, NULL, ?)`,
    )
    .run(articleId, reply.text.trim(), nowAssistant);

  return {
    userMessage: {
      id: Number(userInsert.lastInsertRowid),
      articleId,
      role: 'user',
      content: trimmedMsg,
      attachedSentence: attached,
      createdAt: nowUser,
    },
    assistantMessage: {
      id: Number(assistantInsert.lastInsertRowid),
      articleId,
      role: 'assistant',
      content: reply.text.trim(),
      attachedSentence: null,
      createdAt: nowAssistant,
    },
  };
}

export async function explainDictionaryItem(
  appDb: DatabaseSync,
  gemini: GeminiService,
  input: { kind: 'word' | 'kanji' | 'grammar'; term: string; id?: string; context?: string },
): Promise<{ explanation: string; cached: boolean }> {
  if (input.kind === 'grammar' && input.id) {
    const row = appDb
      .prepare('SELECT detailed_explanation FROM grammar_points WHERE id = ?')
      .get(input.id) as { detailed_explanation: string | null } | undefined;
    if (row?.detailed_explanation) {
      return { explanation: row.detailed_explanation, cached: true };
    }
  }

  const prompt = [
    `Explain this Japanese ${input.kind} clearly in English for a JLPT learner: ${input.term}`,
    input.context ? `Context: ${input.context}` : '',
    'Include nuance, common pitfalls, and 2 short natural Japanese example sentences with English translations.',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await gemini.generateText({
    purpose: 'explain',
    systemInstruction: 'You are a concise Japanese language tutor answering in English.',
    input: prompt,
    estimatedInputTokens: 300,
    estimatedOutputTokens: 600,
  });

  const explanation = res.text.trim();

  if (input.kind === 'grammar' && input.id) {
    appDb
      .prepare('UPDATE grammar_points SET detailed_explanation = ?, updated_at = ? WHERE id = ?')
      .run(explanation, new Date().toISOString(), input.id);
  }

  return { explanation, cached: false };
}
