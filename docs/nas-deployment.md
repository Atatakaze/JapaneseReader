# Running & Deploying Japanese Reader (Local PC & Synology NAS)

## 1. Local PC Quickstart (Node 26+)

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Optional: set `GEMINI_API_KEY` and `APP_PASSWORD` in `.env` (or configure both through the web UI on first launch).
3. Install dependencies and run in development mode:
   ```bash
   npm install
   npm run dev
   ```
   - Angular dev UI: `http://localhost:4200` (proxies `/api` to Express on port `3000`)
   - Production build & start:
     ```bash
     npm run build
     npm start
     ```
4. Build the offline dictionary (either click the banner on the **Dictionary** page or run via CLI):
   ```bash
   npm run import:dict -- --common   # ~22k common words (fast)
   # or
   npm run import:dict               # ~210k full JMdict + KANJIDIC2
   ```

---

## 2. Synology NAS Deployment (Container Manager)

1. Copy this repository to a folder on your NAS, e.g. `/volume1/docker/japanese-reader`.
2. Create `/volume1/docker/japanese-reader/.env` from `.env.example`:
   ```env
   PORT=3000
   DATA_DIR=/app/data
   GEMINI_API_KEY=your_gemini_api_key_here
   APP_PASSWORD=choose_a_strong_initial_password
   TRUST_PROXY=1
   COOKIE_SECURE=auto
   ```
   > After the first boot, your password is stored as an Argon2id hash inside `/app/data/app.db`, so you can remove `APP_PASSWORD` from `.env`.
3. In **Synology Container Manager** → **Project** → **Create**:
   - Point to `/volume1/docker/japanese-reader` (`docker-compose.yml` is detected automatically).
   - Start the project (or run `docker compose up -d --build` over SSH).
4. **Backup:** All persistent state (`app.db` and `dictionary.db`) lives in the single `./data` folder. Back up `/volume1/docker/japanese-reader/data` with Hyper Backup.

---

## 3. External Access over HTTPS (Synology DSM Reverse Proxy)

1. In DSM **Control Panel** → **Login Portal** → **Advanced** → **Reverse Proxy** → **Create**:
   - **Source:** HTTPS, your domain (e.g. `jp.yourdomain.synology.me`), Port `443`
   - **Destination:** HTTP, `localhost`, Port `3000`
2. In **Control Panel** → **Security** → **Certificate**, assign a Let's Encrypt certificate to your domain.
3. Because `TRUST_PROXY=1` and `COOKIE_SECURE=auto` are set in `docker-compose.yml`, Express automatically sets `Secure`, `HttpOnly`, `SameSite=Lax` session cookies when accessed over HTTPS.
4. On your phone, open the HTTPS URL and tap **Add to Home Screen** to install Japanese Reader as a standalone PWA.

---

## 4. Google AI Studio Billing & NT$ Budget Safety Checklist

- Visit [Google AI Studio Spend](https://aistudio.google.com/spend) to claim any Google AI Pro monthly API credits and check official billing.
- Use **Prepay** billing and keep **auto-reload OFF** so you are never charged unexpectedly.
- Set a **Monthly spend cap** on your Google Cloud project in AI Studio.
- In Japanese Reader **Settings → Gemini & Budget (NT$)**:
  - Set your `USD → NT$` rate (default `32`), starting credit (NT\$), and monthly budget cap (NT\$).
  - The app blocks new Gemini calls automatically before exceeding your monthly NT\$ cap, and every **Generate Today's Pack** action shows an estimate before making any API calls.
