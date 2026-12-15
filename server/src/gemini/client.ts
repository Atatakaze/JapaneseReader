import { GoogleGenAI } from '@google/genai';
import type { AppDb } from '../db/app-db.js';
import type { AppSettings, ModelPrice } from '../settings/schema.js';
import { getEffectiveApiKey, getSettings } from '../settings/service.js';
import { getUsageSummary, usdToTwd } from '../usage/service.js';

export type GeminiPurpose =
  | 'generate_article'
  | 'detect_grammar'
  | 'chat'
  | 'practice_chat'
  | 'explain';

export interface GeminiRawCallParams {
  model: string;
  apiKey: string;
  systemInstruction?: string;
  input: string;
  jsonSchema?: Record<string, unknown>;
}

export interface GeminiRawCallResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
}

export type GeminiTransport = (params: GeminiRawCallParams) => Promise<GeminiRawCallResult>;

export class BudgetExceededError extends Error {
  readonly code = 'BUDGET_EXCEEDED';
  constructor(message: string) {
    super(message);
    this.name = 'BudgetExceededError';
  }
}

export class MissingApiKeyError extends Error {
  readonly code = 'MISSING_API_KEY';
  constructor() {
    super('Gemini API key is missing. Sign in with your Gemini API key or configure it in Settings.');
    this.name = 'MissingApiKeyError';
  }
}

const FALLBACK_PRICE: ModelPrice = { inputPer1M: 0.3, outputPer1M: 2.5 };

export function getModelPrice(model: string, settings: AppSettings): ModelPrice {
  return settings.gemini.priceTableUsd[model] ?? FALLBACK_PRICE;
}

export function calculateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  thinkingTokens: number,
  settings: AppSettings,
): number {
  const price = getModelPrice(model, settings);
  const inputUsd = (inputTokens / 1_000_000) * price.inputPer1M;
  const outputUsd = ((outputTokens + thinkingTokens) / 1_000_000) * price.outputPer1M;
  return inputUsd + outputUsd;
}

export const defaultGeminiTransport: GeminiTransport = async (params) => {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const response = await ai.interactions.create({
    model: params.model,
    input: params.input,
    system_instruction: params.systemInstruction,
    store: false,
    ...(params.jsonSchema
      ? {
          response_format: {
            type: 'text' as const,
            mime_type: 'application/json' as const,
            schema: params.jsonSchema,
          },
        }
      : {}),
  });

  const usage = response.usage;
  return {
    text: response.output_text ?? '',
    inputTokens: Number(usage?.total_input_tokens ?? 0),
    outputTokens: Number(usage?.total_output_tokens ?? 0),
    thinkingTokens: Number(usage?.total_thought_tokens ?? 0),
  };
};

function isRetryableGeminiError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status =
    (err as { status?: number; statusCode?: number }).status ??
    (err as { statusCode?: number }).statusCode;
  if (typeof status === 'number') {
    return status === 429 || status >= 500;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|rate limit|temporarily unavailable)\b/i.test(msg);
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiService {
  constructor(
    private readonly db: AppDb,
    private readonly geminiApiKeyEnv: string,
    private readonly transport: GeminiTransport = defaultGeminiTransport,
    private readonly retryBaseDelayMs: number = 500,
  ) {}

  async assertWithinBudget(
    estimatedInputTokens: number,
    estimatedOutputTokens: number,
  ): Promise<void> {
    const settings = await getSettings(this.db);
    const budgetTwd = settings.gemini.monthlyBudgetTwd;
    if (budgetTwd <= 0) {
      return;
    }

    const summary = await getUsageSummary(this.db, settings);
    const estUsd = calculateCostUsd(
      settings.gemini.model,
      estimatedInputTokens,
      estimatedOutputTokens,
      0,
      settings,
    );
    const projectedTwd = usdToTwd(summary.monthCostUsd + estUsd, settings.gemini.usdToTwd);

    if (projectedTwd > budgetTwd) {
      throw new BudgetExceededError(
        `Monthly NT$ budget cap (NT$${budgetTwd}) would be exceeded (current NT$${summary.monthCostTwd.toFixed(1)}, projected NT$${projectedTwd.toFixed(1)}).`,
      );
    }
  }

  private async logUsage(
    purpose: GeminiPurpose,
    model: string,
    inputTokens: number,
    outputTokens: number,
    thinkingTokens: number,
    costUsd: number,
  ): Promise<void> {
    await this.db.run(
      `INSERT INTO gemini_usage (
         created_at, purpose, model, input_tokens, output_tokens, thinking_tokens, cost_usd
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        new Date().toISOString(),
        purpose,
        model,
        inputTokens,
        outputTokens,
        thinkingTokens,
        costUsd,
      ],
    );
  }

  async generateText(params: {
    purpose: GeminiPurpose;
    systemInstruction?: string;
    input: string;
    jsonSchema?: Record<string, unknown>;
    estimatedInputTokens?: number;
    estimatedOutputTokens?: number;
    apiKeyOverride?: string;
  }): Promise<GeminiRawCallResult & { costUsd: number }> {
    const settings = await getSettings(this.db);
    const { key } = await getEffectiveApiKey(
      this.db,
      this.geminiApiKeyEnv,
      params.apiKeyOverride,
    );
    if (!key) {
      throw new MissingApiKeyError();
    }

    const estIn = params.estimatedInputTokens ?? Math.max(200, Math.ceil(params.input.length / 2));
    const estOut = params.estimatedOutputTokens ?? 1200;
    await this.assertWithinBudget(estIn, estOut);

    const model = settings.gemini.model;
    let lastError: unknown;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await this.transport({
          model,
          apiKey: key,
          systemInstruction: params.systemInstruction,
          input: params.input,
          jsonSchema: params.jsonSchema,
        });

        const costUsd = calculateCostUsd(
          model,
          result.inputTokens,
          result.outputTokens,
          result.thinkingTokens,
          settings,
        );
        await this.logUsage(
          params.purpose,
          model,
          result.inputTokens,
          result.outputTokens,
          result.thinkingTokens,
          costUsd,
        );

        return { ...result, costUsd };
      } catch (err) {
        lastError = err;
        if (!isRetryableGeminiError(err) || attempt === 2) {
          throw err;
        }
        await sleep(this.retryBaseDelayMs * Math.pow(2, attempt));
      }
    }

    throw lastError;
  }

  async generateJson<T>(params: {
    purpose: GeminiPurpose;
    systemInstruction?: string;
    input: string;
    jsonSchema: Record<string, unknown>;
    estimatedInputTokens?: number;
    estimatedOutputTokens?: number;
    apiKeyOverride?: string;
  }): Promise<{ data: T; costUsd: number }> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await this.generateText(params);
      try {
        const cleaned = res.text
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '');
        const data = JSON.parse(cleaned) as T;
        return { data, costUsd: res.costUsd };
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(
      `Gemini returned malformed JSON after retry: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
    );
  }
}
