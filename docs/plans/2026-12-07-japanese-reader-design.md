# Japanese Reader — Design (2026-12-07)

## Purpose
A self-hosted Node web app (for local PC or Synology NAS) for daily Japanese reading practice. On demand, it prepares a daily pack of articles (a mix of real sources and Gemini-generated pieces), vocabulary, and grammar points, paired with an offline tap-to-look-up dictionary and a context-aware Gemini chat tutor.

## Decisions
| Topic | Decision |
|---|---|
| Users | Single user, password login (safe to expose externally via Synology reverse proxy + HTTPS) |
| Level | Default N3, changeable anytime (`N5`–`N1`) |
| Categories | User-selectable (news, daily life, culture, travel, business, tech, food, anime/manga, science, sports, etc.); applied to LLM topics and source filtering |
| Article sources | Mix of real sources and Gemini-generated articles |
| Real sources | Yomimaru/Yominews (official per-level feeds `https://yomimaru.app/news/n{level}/feed.json`; feed provides title, English summary, tags, and link → fetch linked page for Japanese text; items tagged `ai-generated` show a badge), Shinobi Japanese (`https://www.shinobi-japanese.com/japanese-stories`; no feed, server-rendered Astro HTML, allowed by `robots.txt`; scrape list + story pages; levels Pre-N5–N2), NHK News Web Easy (optional), and user-added custom RSS feeds with category mapping. Personal study use only; always preserve and link to the original source |
| Generation trigger | Manual only via a "Generate today's pack" button (no background scheduler) |
| Daily pack default | 2 real + 2 LLM articles, 10 vocabulary words, 3 grammar points (all configurable) |
| Dictionary | Offline JMdict + KANJIDIC in SQLite for instant tap pop-ups plus links to Jisho/Weblio; grammar backed by a seed N5–N1 grammar list shipped in the repo, with Gemini mapping article grammar to seed IDs and caching detailed explanations |
| LLM | Gemini only via the official `@google/genai` SDK; default model Gemini 3.8 Flash (configurable) |
| Chat | Context-aware Gemini tutor panel (knows the current article and selected sentence), streaming responses, per-article history, quick-action buttons |
| Explanation language | English (designed so other languages can be added later) |
| Practice features | Out of scope for v1 (no SRS flashcards, quizzes, writing exercises, or TTS); keep a ☆ saved-words list with CSV export |
| Currency & pricing | Model price table stored in USD (per 1M tokens, matching Google's published pricing); per-call costs stored internally in USD; all UI costs, budgets, estimates, and remaining credit displayed in NT$ (TWD) using an editable `usdToTwd` setting (default `32`, no live FX fetch). Format: `NT$` + number (1 decimal place for small amounts) |
| Stack | Angular (standalone components + signals, Angular Material/CDK, PWA) + Node 26 (built-in `node:sqlite` & `node:crypto` `argon2id`) + Express + TypeScript; npm workspaces; single Docker container |

## Architecture

```text
japanese-reader/            (one git repo, npm workspaces)
├─ client/   Angular 2x app  (standalone components + signals, Angular Material/CDK, PWA)
├─ server/   Node 26 + Express + TypeScript (built-in node:sqlite & node:crypto argon2id)
│   ├─ auth/        single-user login (argon2 hash, session cookie, rate-limit)
│   ├─ sources/     importer modules: yomimaru, shinobi, nhk-easy, rss (shared interface)
│   ├─ gemini/      @google/genai wrapper → logs tokens + cost on every call
│   ├─ nlp/         Japanese tokenizer (kuromoji) → word splitting, furigana, dictionary forms
│   ├─ dict/        JMdict + KANJIDIC + grammar DB lookups
│   └─ routes/      REST API + SSE streaming chat endpoint
├─ data/     (volume) app.db (SQLite), dictionary DB, cache   ← only folder to back up
├─ scripts/  import-jmdict.ts (downloads and builds the offline dictionary once)
└─ Dockerfile + docker-compose.yml   (single container; Express serves built Angular app)
```

### Runtime & Configuration
- **Local PC:** `npm run dev` starts the Angular dev server and Express API together with auto-reload.
- **Synology NAS:** `docker compose up -d` in Synology Container Manager with `./data` mounted as a persistent volume. Express serves the static Angular build. External access goes through Synology DSM's reverse proxy with Let's Encrypt HTTPS.
- **Environment variables (`.env`):** `GEMINI_API_KEY`, `APP_PASSWORD` (used on first run to initialize the hashed password, then stored hashed in SQLite), and `PORT`. All other preferences are managed on the Settings page and stored in SQLite.

### SQLite Data Model (Conceptual)
- `settings` — user level, selected categories, source counts/toggles, custom RSS feeds, explanation language, active Gemini model, USD price table, `usdToTwd` rate, starting credit (NT$), monthly budget (NT$), auth password hash.
- `articles` — title, cleaned Japanese body, source name, original URL, `is_ai_generated` flag, category, estimated/assigned JLPT level, reading time, read/unread state, timestamps.
- `article_tokens` — tokenized surface forms, readings, dictionary forms, POS, offsets, linked JMdict entry IDs, JLPT tags.
- `article_grammar` — detected `grammar_point_id` linked to an article and matched sentence offsets.
- `daily_packs` — pack date, linked article IDs, selected 10 vocab entries, selected 3 grammar points, generation status.
- `saved_words` — ☆ bookmarked dictionary entries and optional context sentences from articles.
- `chat_messages` — per-article conversation turns (role, content, attached sentence, timestamp).
- `gemini_usage` — timestamp, purpose (`generate_article`, `detect_grammar`, `chat`, `explain`), model, input/output/thinking tokens, calculated cost in USD.
- `grammar_points` — seeded N5–N1 grammar patterns (pattern, meaning, short note, example, cached detailed explanation).
- Dictionary tables — imported JMdict entries/senses/readings and KANJIDIC character data.

## Screens & User Flows

### 1. Today
- **Header:** quick level switcher badge (`N3 ▾`), live usage meter (e.g. `Today 12k tok · Month NT$1.2 / est. NT$318 left`), and the **Generate today's pack** button (becomes **Regenerate** or **Add one more article** once today's pack exists).
- **Generate confirmation dialog:** previews planned contents (e.g. 2 real + 2 LLM articles, 10 words, 3 grammar points) alongside estimated token count and cost in NT$. Clicking **Cancel** makes zero Gemini calls. Confirming shows a live step-by-step progress list (fetching Yomimaru ✓ → Shinobi ✓ → writing article 1… → picking vocabulary…).
- **Daily pack view:** article cards (title, source, `≈N3` level badge, category, estimated reading time, 🤖 badge for LLM/AI-rewritten articles), **Vocabulary of the day** (10 words), and **3 Grammar cards**.

### 2. Reader
- Displays Japanese text with configurable **furigana** mode (*all*, *only above my level*, or *none*), font size, and horizontal/vertical text toggle.
- **Tap any word:** opens an instant pop-up showing dictionary form, reading, English meaning from JMdict, JLPT level, a ☆ save toggle, and external links to Jisho and Weblio.
- **Grammar highlights:** pack grammar points are underlined in the text; tapping opens the grammar card.
- **Sentence explanation:** selecting a sentence offers **Explain this sentence**, which opens the chat panel with that sentence pre-attached.
- Shows a link back to the original article and source.

### 3. Chat Panel
- Side drawer on desktop, bottom sheet on mobile. Automatically includes the current article and pack as context.
- Streams replies over Server-Sent Events (SSE).
- Quick-action buttons: *Explain sentence*, *Grammar breakdown*, *More examples*, and *Check my Japanese*.
- Conversation history is saved per article.

### 4. Dictionary
- Search by kanji, kana, rōmaji, or English across three tabs: **Words**, **Kanji**, and **Grammar**.
- Entry view displays offline definitions, kanji breakdown, example sentences pulled from your saved articles, and an **Ask Gemini** button for deeper nuance.

### 5. Archive & Saved Words
- Browse past daily packs by date with filters for source, category, level, and read/unread status.
- View the ☆ saved-words list and export it as CSV (for importing into Anki or other tools later).

### 6. Settings
- Target JLPT level (`N5`–`N1`) and category toggles.
- Article mix counts, source on/off switches, and custom RSS feed management with category mapping.
- Explanation language (English in v1).
- Gemini settings: API key, model selector, editable USD price table per 1M tokens, `usdToTwd` exchange rate (default `32`), starting credit in NT$, monthly budget cap in NT$, and a direct link to the AI Studio Spend page.
- Change password.

## Generate Pipeline
Triggered manually via **Generate today's pack**, updating progress live:
1. **Estimate:** Compute expected input/output tokens and estimated cost in NT$ from prompt templates and historical averages. Confirm or cancel before any Gemini call runs.
2. **Fetch real articles (0 Gemini cost):** Query each enabled importer (`yomimaru`, `shinobi`, `nhk-easy`, custom RSS) via a shared importer interface (`fetchList` → `fetchArticle` → normalized plain Japanese text, metadata, level, category). Skip already-imported URLs. If an importer fails, record `⚠️` on that source and continue building the pack with remaining sources.
3. **Write LLM articles:** One Gemini call per article returning structured JSON `{title, body, category, level, targetVocab[], targetGrammar[]}`, guided by the user's JLPT level, chosen categories, and recently saved ☆ words so they reappear in context.
4. **Tokenize & level-estimate (0 Gemini cost):** `kuromoji` tokenizes each article into words with readings and dictionary forms, cross-referenced against JMdict and JLPT word lists to assign an estimated level badge (`≈N3`) and rank unfamiliar vocabulary.
5. **Detect grammar points:** One lightweight Gemini call per article identifies grammar patterns present in the text, maps them to IDs in `grammar_points`, and returns the matching sentences.
6. **Assemble & save:** Pick 10 vocabulary items (prioritizing words at or slightly above the user's level) and 3 grammar points, and save the pack. Each article is persisted immediately as it completes so partial runs are never lost; a **Retry failed** action resumes remaining items.

## Gemini Usage Tracking & Budget Control
- **Single wrapper:** All Gemini requests (article generation, grammar detection, chat, explain) pass through one server-side wrapper around `@google/genai` (default `gemini-3.8-flash`). It reads token usage metadata (`input`, `output`, `thinking`) from every response, computes the USD cost from the editable price table, and inserts a row into `gemini_usage`.
- **Pre-call budget gate:** Before executing any Gemini call, the wrapper checks `(current month spend USD + call estimate USD) * usdToTwd <= monthlyBudgetTwd`. If it would exceed the user's NT$ budget, the call is blocked immediately with a clear error.
- **Usage meter & remaining credit:** Because the Gemini API does not expose account balance or remaining quota via API, the header meter displays today's and this month's tokens and NT$ cost, plus **estimated remaining credit** (`startingCreditTwd - trackedSpendTwd`), alongside a link to `https://aistudio.google.com/spend` for official billing figures.
- **Billing safety recommendations:** Use Google AI Studio prepay credits, keep auto-reload turned off, and configure a project monthly spend cap in AI Studio.
- **Chat cost control:** Chat requests send the current article plus only the last `N` messages rather than unbounded full transcripts.

## Error Handling, Security & Testing

### Error Handling
- **Importers:** Run independently with request timeouts, up to 2 retries, and polite delays between fetches. Failures are logged and surfaced as `⚠️` in Settings without aborting the rest of the pack.
- **Gemini calls:** Retry `429` (rate limit) and `5xx` errors with backoff up to 3 times. Budget exceeded or invalid API key errors fail fast with an actionable message. Malformed JSON responses retry once before skipping that article.
- **First-run setup:** If the offline dictionary DB is not built yet, a setup screen guides the one-time download/import (~60 MB) via `scripts/import-jmdict.ts`.

### Security
- Single-user password stored as an `argon2` hash; sessions use `httpOnly`, `Secure` (when behind HTTPS), `SameSite` cookies.
- Login endpoint rate-limited (5 attempts per 15 minutes).
- `helmet` security headers enabled; all API routes require an authenticated session.
- `GEMINI_API_KEY` remains strictly server-side and is never exposed to the browser.
- Express `trust proxy` is configurable for Synology DSM reverse proxy deployments.

### Testing
- **Server (Vitest):** Unit and integration tests for importers using saved HTML/JSON fixtures (offline, deterministic), `kuromoji` tokenization and furigana generation, USD/NT$ cost math and budget enforcement, and generation/chat flows with a mocked Gemini wrapper.
- **Client:** Angular component tests for the Reader word pop-up and Generate confirmation dialog.
- **End-to-end (Playwright):** One full flow test with mocked Gemini: log in → generate pack → open Reader → tap a word to verify dictionary lookup.

## Milestones
- **M1 — Foundation:** npm workspace repo structure, Express + Angular skeleton, SQLite + migrations, auth login, Settings page (including `usdToTwd` and NT$ budget), Docker + Compose setup.
- **M2 — Dictionary:** `import-jmdict.ts` for JMdict, KANJIDIC, and seeded N5–N1 grammar list; `kuromoji` tokenizer and furigana builder; Dictionary search page.
- **M3 — Reader:** Article storage, Reader screen with furigana modes, tap-to-look-up pop-up, grammar underlines, ☆ save words.
- **M4 — Sources:** Importer interface and implementations for Yomimaru, Shinobi Japanese, NHK News Web Easy, and custom RSS feeds.
- **M5 — Gemini & Today:** `@google/genai` wrapper, usage meter and NT$ budget guard, LLM article generation, grammar detection, multi-step Generate pipeline with live progress, Today screen.
- **M6 — Chat & Polish:** Streaming chat drawer/sheet, sentence explanation, Archive filters, CSV export, PWA support, Synology NAS deployment guide.
- **Later (post-v1):** Spaced-repetition flashcards (SRS), comprehension quizzes, grammar exercises, writing correction, TTS/listening practice, additional explanation languages.
