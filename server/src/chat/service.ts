import type { AppDb } from '../db/app-db.js';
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

export async function listChatMessages(appDb: AppDb, articleId: number): Promise<ChatMessage[]> {
  const rows = await appDb.queryAll<ChatRow>(
    'SELECT * FROM chat_messages WHERE article_id = ? ORDER BY id ASC',
    [articleId],
  );
  return rows.map(mapRow);
}

export async function clearChatMessages(appDb: AppDb, articleId: number): Promise<void> {
  await appDb.run('DELETE FROM chat_messages WHERE article_id = ?', [articleId]);
}

export async function sendArticleChat(
  appDb: AppDb,
  gemini: GeminiService,
  articleId: number,
  input: { message: string; attachedSentence?: string | null; sessionApiKey?: string },
): Promise<{ userMessage: ChatMessage; assistantMessage: ChatMessage }> {
  const article = await appDb.queryOne<{
    id: number;
    title: string;
    body: string;
    level: string;
    category: string;
  }>('SELECT id, title, body, level, category FROM articles WHERE id = ?', [articleId]);

  if (!article) {
    throw new Error('ARTICLE_NOT_FOUND');
  }

  const recentRows = await appDb.queryAll<ChatRow>(
    `SELECT * FROM (
       SELECT * FROM chat_messages WHERE article_id = ? ORDER BY id DESC LIMIT ?
     ) ORDER BY id ASC`,
    [articleId, MAX_HISTORY_TURNS],
  );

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
    apiKeyOverride: input.sessionApiKey,
  });

  const nowUser = new Date().toISOString();
  const userInsert = await appDb.run(
    `INSERT INTO chat_messages (article_id, role, content, attached_sentence, created_at)
     VALUES (?, 'user', ?, ?, ?)`,
    [articleId, trimmedMsg, attached, nowUser],
  );

  const nowAssistant = new Date().toISOString();
  const assistantInsert = await appDb.run(
    `INSERT INTO chat_messages (article_id, role, content, attached_sentence, created_at)
     VALUES (?, 'assistant', ?, NULL, ?)`,
    [articleId, reply.text.trim(), nowAssistant],
  );

  return {
    userMessage: {
      id: userInsert.lastInsertRowid,
      articleId,
      role: 'user',
      content: trimmedMsg,
      attachedSentence: attached,
      createdAt: nowUser,
    },
    assistantMessage: {
      id: assistantInsert.lastInsertRowid,
      articleId,
      role: 'assistant',
      content: reply.text.trim(),
      attachedSentence: null,
      createdAt: nowAssistant,
    },
  };
}

export async function explainDictionaryItem(
  appDb: AppDb,
  gemini: GeminiService,
  input: {
    kind: 'word' | 'kanji' | 'grammar';
    term: string;
    id?: string;
    context?: string;
    sessionApiKey?: string;
  },
): Promise<{ explanation: string; cached: boolean }> {
  if (input.kind === 'grammar' && input.id) {
    const row = await appDb.queryOne<{ detailed_explanation: string | null }>(
      'SELECT detailed_explanation FROM grammar_points WHERE id = ?',
      [input.id],
    );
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
    apiKeyOverride: input.sessionApiKey,
  });

  const explanation = res.text.trim();

  if (input.kind === 'grammar' && input.id) {
    await appDb.run(
      'UPDATE grammar_points SET detailed_explanation = ?, updated_at = ? WHERE id = ?',
      [explanation, new Date().toISOString(), input.id],
    );
  }

  return { explanation, cached: false };
}
