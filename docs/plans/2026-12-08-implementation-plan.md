# Japanese Reader — Implementation Plan (M1–M6)

Reference design: [2026-12-07-japanese-reader-design.md](./2026-12-07-japanese-reader-design.md)

## Runtime & Workspace Conventions
- **Runtime:** Node 26 LTS (`node:sqlite` `DatabaseSync` + `node:crypto` `argon2Sync` for Argon2id password hashing — zero native addons).
- **Monorepo:** npm workspaces (`server/`, `client/`) at the repo root.
- **Currency rule:** Gemini model pricing is stored in USD per 1M tokens (`priceTableUsd`); every API call records its cost in USD (`gemini_usage.cost_usd`). All UI meters, estimates, budgets, and remaining credits display in NT$ using the editable `usdToTwd` setting (default `32`).

---

## M1 — Foundation (Current Milestone)
**Goal:** Runnable monorepo with authenticated Express + SQLite API, Angular shell + Settings UI, NT$ budget/usage summary endpoint, and Docker support.

### Deliverables
1. **Root monorepo & Docker:** `package.json` workspaces, `.gitignore`, `.env.example`, `Dockerfile` (`node:26-slim` multi-stage), `docker-compose.yml` (`./data:/app/data`).
2. **Database & Migrations (`server/src/db/`):**
   - `001_initial.ts`: `_migrations`, `settings`, `sessions`, `gemini_usage`.
3. **Auth (`server/src/auth/`, `server/src/routes/auth.ts`):**
   - Argon2id password hashing (`node:crypto`), SHA-256 hashed 30-day session tokens in `jr_session` (`httpOnly`, `SameSite=Lax`, configurable `Secure`), login rate limiting (5 failures / 15 min), `helmet` headers.
   - Endpoints: `GET /api/auth/status`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/change-password`.
   - First-run bootstrap from `APP_PASSWORD` env var if no password is stored yet.
4. **Settings & Usage Summary (`server/src/settings/`, `server/src/usage/`, `server/src/routes/`):**
   - Zod-validated defaults (`level: 'N3'`, categories, `dailyPack: 2/2/10/3`, sources, `explanationLanguage: 'en'`, Gemini model `gemini-3.8-flash`, USD price table, `usdToTwd: 32`, `startingCreditTwd: 320`, `monthlyBudgetTwd: 100`).
   - `GET/PUT/PATCH /api/settings` (never leaks raw `GEMINI_API_KEY`; exposes `hasApiKey`, `apiKeySource`, `apiKeyPreview`).
   - `GET /api/usage/summary` (aggregates today/month tokens & USD costs, converts to NT$, computes `estimatedRemainingCreditTwd`).
5. **Angular Frontend (`client/`):**
   - Angular 2x standalone + signals + Angular Material/CDK.
   - Routes: `/login`, `/` (guarded by `authGuard` → `ShellComponent` with `/today`, `/dictionary`, `/archive`, `/settings`).
   - Toolbar with quick JLPT level switcher and live NT$ usage meter linking to AI Studio Spend.
   - Complete Settings page (Study Preferences, Article Sources + custom RSS CRUD, Gemini & NT$ Budget + editable USD price table, Change Password).
6. **Verification:** Vitest suite for auth, rate limit, settings validation/secret masking, and usage NT$ calculation; `npm run build` for server + client; production server health & SPA smoke check.

---

## M2 — Offline Dictionary & Japanese NLP
**Goal:** Local JMdict + KANJIDIC + seeded N5–N1 grammar database, `kuromoji` tokenizer/furigana builder, and Dictionary search UI.

### Deliverables
1. **Migration `002_dictionary.ts`:** `dict_entries`, `dict_kanji`, `grammar_points` (seeded N5–N1 list shipped under `server/data/grammar-seed.json`).
2. **Import Script (`scripts/import-jmdict.ts`):** Downloads/parses JMdict & KANJIDIC (~60 MB) into `data/dictionary.db` (or `data/app.db`), runnable via CLI and triggered from first-run setup UI if missing.
3. **NLP (`server/src/nlp/`):** `kuromoji` wrapper generating tokens (`surface`, `reading`, `dictForm`, `pos`, `jlptLevel`, character offsets) and furigana segments.
4. **Dictionary API (`server/src/routes/dict.ts`):**
   - `GET /api/dict/status` (built/unbuilt + entry counts), `POST /api/dict/import`.
   - `GET /api/dict/search?q=&tab=words|kanji|grammar` (supports kanji, kana, rōmaji, English).
   - `GET /api/dict/word/:id`, `GET /api/dict/kanji/:char`, `GET /api/dict/grammar/:id` (includes matching saved article examples).
5. **Frontend:** Dictionary page (`/dictionary`) with Words / Kanji / Grammar tabs, search bar, detail panel, and first-run dictionary setup banner.
6. **Verification:** Vitest tests for tokenizer/furigana edge cases and dictionary search queries on a sample fixture DB.

---

## M3 — Reader & Saved Words
**Goal:** Persist articles and tokenized content, and build the interactive Reader with furigana modes, tap-to-look-up pop-up, grammar underlines, and ☆ saved words.

### Deliverables
1. **Migration `003_articles.ts`:** `articles`, `article_tokens`, `article_grammar`, `saved_words`.
2. **Article & Saved-Words API (`server/src/routes/articles.ts`, `saved-words.ts`):**
   - `GET /api/articles/:id` (article + tokens + detected grammar + read state), `PATCH /api/articles/:id/read`.
   - `GET/POST/DELETE /api/saved-words`, `GET /api/saved-words/export.csv`.
3. **Frontend Reader (`/read/:id`):**
   - Furigana mode toggle (*All*, *Above my level*, *None*), font size, horizontal/vertical writing toggle.
   - Tap word → instant CDK Overlay pop-up (dictionary form, reading, English meanings, JLPT badge, ☆ save toggle, Jisho & Weblio links).
   - Underlined grammar spans → tap to open grammar card.
   - Original source attribution & link.
4. **Verification:** Server API tests for article retrieval & saved-word CRUD; Angular component tests for the Reader word pop-up.

---

## M4 — Real Article Sources
**Goal:** Unified importer interface and real-source adapters for Yomimaru, Shinobi Japanese, NHK News Web Easy, and custom RSS feeds.

### Deliverables
1. **Importer Contract (`server/src/sources/types.ts`):** `fetchList(opts)` + `fetchArticle(url)` returning normalized `{ title, body, source, url, isAiGenerated, category, level, publishedAt }`, with shared HTTP client (timeouts, 2 retries, polite delay, `⚠️` health tracking in DB).
2. **Adapters:**
   - `yomimaru.ts`: reads `https://yomimaru.app/news/n{level}/feed.json`, maps tags to categories, fetches article HTML for clean Japanese text, preserves `ai-generated` tag.
   - `shinobi.ts`: parses Astro HTML from `https://www.shinobi-japanese.com/japanese-stories` and story pages (Pre-N5–N2).
   - `nhk-easy.ts`: optional NHK News Web Easy adapter.
   - `rss.ts`: generic RSS/Atom parser for user-configured feeds with category mapping.
3. **Source Health API:** `GET /api/sources/status` and `POST /api/sources/test`.
4. **Verification:** Vitest tests using saved HTML/JSON fixtures (zero network calls in CI).

---

## M5 — Gemini Wrapper, Daily Pack Generation & Today Screen
**Goal:** `@google/genai` integration with USD/NT$ usage logging & budget guard, multi-step Generate pipeline, and the Today home screen.

### Deliverables
1. **Migration `004_daily_packs.ts`:** `daily_packs`, `daily_pack_articles`, `daily_pack_vocab`, `daily_pack_grammar`.
2. **Gemini Wrapper (`server/src/gemini/client.ts`):**
   - Single entry point using `@google/genai` (`gemini-3.8-flash` default).
   - Pre-call NT$ budget check (`(monthSpendUsd + estimateUsd) * usdToTwd <= monthlyBudgetTwd`).
   - Retry backoff (`429`/`5xx` ×3), fast-fail on invalid key or budget exceeded, retry once on malformed JSON.
   - Logs token metadata and USD cost to `gemini_usage` on every call.
3. **Generate Pipeline (`server/src/packs/generator.ts`):**
   - `POST /api/packs/estimate` → returns planned counts, estimated tokens, and NT$ cost.
   - `POST /api/packs/generate` (SSE progress stream) → fetch real articles → generate LLM articles (structured JSON incorporating level, categories, and recent ☆ words) → tokenize & estimate level → detect grammar → select 10 vocab & 3 grammar → persist incrementally with `Retry failed` support.
4. **Today Screen (`/today`):**
   - Generate/Regenerate/Add-one button, confirmation dialog (tokens + NT$ estimate; Cancel = 0 calls), live progress stepper, article cards (`≈N3`, category, reading time, 🤖 badge), Vocabulary of the day, and 3 Grammar cards.
5. **Verification:** Vitest tests for USD/NT$ cost math, budget gate rejection, and full pack generation with a mocked Gemini wrapper; Angular component test for Generate dialog.

---

## M6 — Chat Tutor, Archive, CSV Export, PWA & NAS Guide
**Goal:** Context-aware streaming Gemini chat, sentence explanation from Reader, Archive filtering, CSV export, PWA manifest/service worker, and Synology NAS deployment docs.

### Deliverables
1. **Migration `005_chat.ts`:** `chat_messages`.
2. **Chat API (`server/src/routes/chat.ts`):**
   - `GET /api/articles/:id/chat`, `POST /api/articles/:id/chat` (SSE streaming, context = current article + last `N` messages, budget-checked & logged to `gemini_usage`).
   - Dictionary "Ask Gemini" endpoint for nuance/examples.
3. **Frontend:**
   - Responsive Chat panel (side drawer on desktop, bottom sheet on mobile) with quick actions (*Explain sentence*, *Grammar breakdown*, *More examples*, *Check my Japanese*).
   - Reader text selection → **Explain this sentence** opens chat with sentence attached.
   - Archive & Saved Words page (`/archive`) with filters (date, source, category, level, read/unread) and CSV download.
   - Angular PWA manifest + service worker configuration.
4. **Docs & E2E:**
   - `docs/nas-deployment.md` (Synology Container Manager + DSM reverse proxy + Let's Encrypt HTTPS + AI Studio prepay/spend-cap checklist).
   - One Playwright E2E test (mocked Gemini: log in → generate pack → open Reader → tap word).
