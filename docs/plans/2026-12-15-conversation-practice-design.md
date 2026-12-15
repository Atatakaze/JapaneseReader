# Conversation Practice Chat Design

**Date:** 2026-12-15
**Status:** Validated

## Goal

Add a dedicated **Conversation** tab to Japanese Reader so the user can practice interactive Japanese conversation with Gemini on iPhone Safari and desktop without storing chat logs in Turso.

## Core Decisions

- **Behavior:** Gemini replies naturally in Japanese matched to the user's active JLPT level (`N5`–`N1` from Settings) and attaches a short English **coaching note** only when the user's Japanese has a grammar, particle, or phrasing improvement.
- **Persistence:** Fresh in-memory scratchpad every time—no chat history persisted to SQLite/Turso; a **Clear** button resets the scratchpad immediately.
- **UI Scope:** Minimal Bunkobon-style chat page (header with active JLPT level + Clear button, Japanese reply + optional English coaching bubbles, iPhone-friendly bottom composer).
- **Architecture:** Stateless Express endpoint (`POST /api/practice-chat`) routed through the existing `GeminiService` so per-session `X-Gemini-Key`, `NT$` usage tracking, monthly `NT$` budget enforcement, and `429`/5xx retries stay unified.

## Backend Design

- Add `'practice_chat'` to `GeminiPurpose` in `server/src/gemini/client.ts` (no DB migration required; `gemini_usage.purpose` is `TEXT NOT NULL`).
- Add `sendPracticeChat` in `server/src/chat/service.ts`:
  - Loads active JLPT `level` from `getSettings(appDb)`.
  - Trims client-provided `history` to the most recent 12 turns.
  - Calls `gemini.generateJson<{ reply: string; coaching: string | null }>` with a strict JSON schema (`reply` required non-empty string, `coaching` string or `null`), system instruction tuned to the user's JLPT level, and `apiKeyOverride: sessionApiKey`.
- Add `POST /api/practice-chat` in `server/src/routes/chat.ts`:
  - Protected by `requireAuth(appDb)`, reads `X-Gemini-Key` via `extractRequestGeminiKey(req)`.
  - Validates body with Zod (`message`: 1–2000 chars; `history`: optional array of `{ role: 'user' | 'assistant', content: string }`, up to 40 items, sliced to last 12 server-side).
  - Maps `BudgetExceededError` → `402`, `MissingApiKeyError` → `400`, validation errors → `400`.

## Frontend Design

- Add `PracticeChatTurn` & `PracticeChatResponse` models in `client/src/app/core/models.ts`.
- Add `sendPracticeChat(message, history)` in `client/src/app/core/chat.service.ts` (using Angular `HttpClient`, so `apiInterceptor` automatically targets Render and injects `Authorization: Bearer` + `X-Gemini-Key`).
- Create `client/src/app/pages/conversation/conversation.component.ts`:
  - Compact header (`会話 · Conversation`, active JLPT level pill, **Clear** button).
  - Scrollable Bunkobon message stream: right-aligned ink user bubbles, left-aligned paper Japanese reply bubbles with optional tinted English coaching note below.
  - Typing indicator with a gentle cold-start hint after 6 seconds.
  - Bottom sticky composer with `env(safe-area-inset-bottom)` padding for iPhone Safari, `Enter` to send / `Shift+Enter` for newline, preserving draft text on error.
  - Refreshes `UsageService.load()` after every successful turn.
- Add lazy route `/conversation` in `client/src/app/app.routes.ts` and sidenav item **Conversation** in `client/src/app/layout/shell.component.ts`.

## Verification Plan

- Server Vitest (`server/src/__tests__/chat.test.ts`): test auth guard, `X-Gemini-Key`, active JLPT level + history forwarding, `{ reply, coaching }` with both string and `null` coaching, `'practice_chat'` usage logging, Zod validation, and `NT$` budget cap (`402`).
- Client Vitest (`client/src/app/pages/conversation/conversation.component.spec.ts`): test sending a turn, rendering Japanese reply + coaching note, hiding coaching note when `null`, preserving draft on error, and clearing the scratchpad.
- Full workspace build (`npm.cmd run build`), GitHub Pages base-href build, and full server + client test suites.
