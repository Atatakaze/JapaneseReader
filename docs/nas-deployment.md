# Synology NAS + Tailscale Deployment Guide (Zero Exposed Ports)

Host the **SQLite database (`app.db` + `dictionary.db`)**, **Express API**, and **Angular frontend** all together on your Synology NAS, accessible from iPhone Safari anywhere via **Tailscale HTTPS**—with **zero ports opened on your router or NAS**.

```text
iPhone Safari (Tailscale ON)
  └─ Private HTTPS ─▶ https://japanese-reader.<your-tailnet>.ts.net
       └─ tailscale sidecar (TS_USERSPACE=true, AllowFunnel=false)
            └─ http://127.0.0.1:3000 ─▶ japanese-reader (Node 26 + Express + Angular)
                                            └─ /volume1/docker/japanese-reader/data/
                                                 ├── app.db
                                                 └── dictionary.db
```

---

## Step 1 — Configure Tailscale Admin Console (2 Minutes)

1. Sign in at [login.tailscale.com/admin](https://login.tailscale.com/admin).
2. Open the **DNS** tab:
   - Enable **MagicDNS**.
   - Under **HTTPS Certificates**, click **Enable HTTPS** *(required so Tailscale automatically issues a trusted Let's Encrypt certificate for your private `.ts.net` URL)*.
   - Note your tailnet name shown on this page (e.g., `tail12345.ts.net`).
3. Open **Settings → Keys → Generate auth key**:
   - **Description:** `japanese-reader-nas`
   - Toggle **Reusable** ON, leave **Ephemeral** OFF.
   - Click **Generate key** and copy the `tskey-auth-...` string.

---

## Step 2 — Put the Project & `.env` on Your Synology NAS

1. Place this repository at `/volume1/docker/japanese-reader`:
   - **Via SSH (easiest for future updates):**
     ```bash
     git clone https://github.com/<your-github-username>/JapaneseReader.git /volume1/docker/japanese-reader
     ```
   - **Or via File Station / SMB:** copy the project folder into `docker/japanese-reader` *(skip copying `node_modules/` and `client/dist/` so upload is fast and Docker builds cleanly)*.
2. Inside `/volume1/docker/japanese-reader`, make sure these two empty folders exist (create them in File Station if missing):
   - `data` *(stores your SQLite `app.db` and offline `dictionary.db`)*
   - `tailscale/state` *(stores Tailscale machine identity and TLS cert)*
3. Create `/volume1/docker/japanese-reader/.env` (copy from `.env.example`) with:
   ```env
   TS_HOSTNAME=japanese-reader
   TS_AUTHKEY=tskey-auth-paste-your-key-here

   # Recommended: leave blank so your Gemini API key stays strictly in iPhone Keychain
   # (same Username + Gemini Key login flow). Or paste your key here to store it on the NAS.
   GEMINI_API_KEY=

   # Leave blank to register your Username + Gemini API Key in Safari on first launch
   APP_USERNAME=
   APP_PASSWORD=
   RESET_AUTH=false
   ```
   > `docker-compose.yml` automatically sets `TURSO_DATABASE_URL=""`, `DATA_DIR=/app/data`, `TRUST_PROXY=1`, and `COOKIE_SECURE=auto`, so the NAS always uses local SQLite and needs no CORS configuration.

---

## Step 3 — Build & Start in Synology Container Manager

1. Open DSM **Container Manager** → **Project** → **Create**.
2. Fill in:
   - **Project name:** `japanese-reader`
   - **Path:** `/volume1/docker/japanese-reader`
   - **Source:** select **Use existing docker-compose.yml** *(detected automatically)*.
3. Click **Next** → **Next** → **Done** to build and start both containers (`japanese-reader-tailscale` and `japanese-reader`).
   - The first Docker build takes ~2–4 minutes while Node compiles the server and Angular bundle.
   - *(Note: `docker-entrypoint.sh` automatically sets ownership on `/app/data`, so you don't need any SSH `chown` commands, and `TS_USERSPACE=true` requires no `/dev/net/tun` kernel setup on Synology.)*
4. Once both containers are running, open **Tailscale Admin Console → Machines**:
   - Find **`japanese-reader`**, click `...` → **Disable key expiry** so the NAS never disconnects after 180 days.
   - Copy its full domain name: `japanese-reader.<your-tailnet>.ts.net`.

*(CLI alternative over SSH inside `/volume1/docker/japanese-reader`: `docker compose up -d --build`.)*

---

## Step 4 — Access from iPhone Safari & Install Dictionary

1. Install **Tailscale** from the iOS App Store, sign in with the same account, and turn Tailscale **ON**.
2. Open **`https://japanese-reader.<your-tailnet>.ts.net`** in **iPhone Safari**.
   - *(The very first HTTPS visit takes ~5–10 seconds while Tailscale provisions the Let's Encrypt certificate.)*
3. On the **First-run setup** screen:
   - Enter your **Username** and **Gemini API Key** → tap **Create Account & Enter**.
   - Tap **Save Password** when Safari offers to save it to **iPhone Keychain** (Face ID autofill).
   - Tap **Share → Add to Home Screen** for a full-screen app experience.
4. Open the **Dictionary** tab and tap **Download Full (~210k)** (or **Common (~22k)**). Because it's stored in `/volume1/docker/japanese-reader/data/dictionary.db`, it persists permanently across container restarts and updates.

---

## Updating, Backups & Troubleshooting

- **Updating after new commits:**
  - Pull new code (`git pull` in `/volume1/docker/japanese-reader` or copy updated files).
  - In **Container Manager → Project → `japanese-reader`**, click **Action → Build** (rebuilds the image while preserving `./data` and `./tailscale/state`).
- **Backups:**
  - Back up `/volume1/docker/japanese-reader/data` with Synology **Hyper Backup**—that single folder contains all your articles, daily packs, saved words, settings, usage history, and offline dictionary.
- **Need to reset your login key hash?**
  - Set `RESET_AUTH=true` in `.env`, restart the project once, then change it back to `RESET_AUTH=false`. All articles and saved words stay intact.
- **Want plain HTTP access on your home LAN without Tailscale?**
  - Uncomment the `ports:` section under `tailscale:` in `docker-compose.yml` (`"3000:3000"`), rebuild/restart, and open `http://<nas-lan-ip>:3000`.
- **HTTPS page won't load on first visit?**
  - Check Container Manager → `japanese-reader-tailscale` logs: verify both **MagicDNS** and **HTTPS Certificates** are enabled in Tailscale Admin Console → **DNS**, and that `TS_AUTHKEY` in `.env` hasn't expired.

---

## Local PC Quickstart (Node 26+)

1. Copy `.env.example` to `.env` (leave `TS_AUTHKEY` blank for local dev).
2. Install and run:
   ```bash
   npm install
   npm run dev
   ```
   - Angular dev UI: `http://localhost:4200` (proxies `/api` to Express on port `3000`)
   - Production build & start: `npm run build && npm start`
3. Build the offline dictionary from the **Dictionary** page or CLI:
   ```bash
   npm run import:dict -- --common   # ~22k common words (fast)
   npm run import:dict               # ~210k full JMdict + KANJIDIC2
   ```
