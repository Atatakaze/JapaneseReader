import type { DatabaseSync } from 'node:sqlite';
import type { AppSettings } from '../settings/schema.js';

export const AI_STUDIO_SPEND_URL = 'https://aistudio.google.com/spend';

export interface UsageSummary {
  todayTokens: number;
  todayCostUsd: number;
  todayCostTwd: number;
  monthTokens: number;
  monthCostUsd: number;
  monthCostTwd: number;
  monthlyBudgetTwd: number;
  startingCreditTwd: number;
  estimatedRemainingCreditTwd: number;
  usdToTwd: number;
  spendUrl: string;
}

export function usdToTwd(usd: number, rate: number): number {
  return Math.round(usd * rate * 100) / 100;
}

export function getUsageSummary(
  db: DatabaseSync,
  settings: AppSettings,
  now: Date = new Date(),
): UsageSummary {
  const iso = now.toISOString();
  const todayPrefix = `${iso.slice(0, 10)}%`;
  const monthPrefix = `${iso.slice(0, 7)}%`;

  const todayRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(input_tokens + output_tokens + thinking_tokens), 0) AS tokens,
         COALESCE(SUM(cost_usd), 0) AS costUsd
       FROM gemini_usage
       WHERE created_at LIKE ?`,
    )
    .get(todayPrefix) as { tokens: number; costUsd: number };

  const monthRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(input_tokens + output_tokens + thinking_tokens), 0) AS tokens,
         COALESCE(SUM(cost_usd), 0) AS costUsd
       FROM gemini_usage
       WHERE created_at LIKE ?`,
    )
    .get(monthPrefix) as { tokens: number; costUsd: number };

  const rate = settings.gemini.usdToTwd;
  const todayCostUsd = Number(todayRow.costUsd || 0);
  const monthCostUsd = Number(monthRow.costUsd || 0);
  const todayCostTwd = usdToTwd(todayCostUsd, rate);
  const monthCostTwd = usdToTwd(monthCostUsd, rate);
  const estimatedRemainingCreditTwd = Math.max(
    0,
    Math.round((settings.gemini.startingCreditTwd - monthCostTwd) * 100) / 100,
  );

  return {
    todayTokens: Number(todayRow.tokens || 0),
    todayCostUsd,
    todayCostTwd,
    monthTokens: Number(monthRow.tokens || 0),
    monthCostUsd,
    monthCostTwd,
    monthlyBudgetTwd: settings.gemini.monthlyBudgetTwd,
    startingCreditTwd: settings.gemini.startingCreditTwd,
    estimatedRemainingCreditTwd,
    usdToTwd: rate,
    spendUrl: AI_STUDIO_SPEND_URL,
  };
}
