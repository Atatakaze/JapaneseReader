# Free Cloud Deployment Guide (GitHub Pages + Render Free + Turso + iPhone Safari)

Access Japanese Reader from **iPhone Safari** (and as a Home Screen PWA) for **$0/month with no credit card** and **no open PC/NAS ports**.

---

## Architecture & Security Model

- **Frontend:** Hosted on **GitHub Pages** (`https://<your-github-username>.github.io/<repo-name>/`).
- **Backend API:** Hosted on **Render Free** (`Dockerfile.api`, Node 26 + `kuromoji` + pre-baked ~22k JMdict/KANJIDIC2 offline dictionary).
- **Database:** Hosted on **Turso Free** (SQLite-compatible libSQL, 5 GB storage, 500M reads/mo).
- **Gemini API Key Security:**
  - Never stored in GitHub, Render env vars, or Turso.
  - On first sign-in, you enter **Username** + **Gemini API Key**. iPhone Safari prompts **Save Password** into **iPhone Keychain** (Face ID autofill).
  - The server stores only a **one-way Argon2id hash** of your key in Turso to block unauthorized visitors.
  - During your session, the plaintext key stays **only in browser `sessionStorage`**, is sent over HTTPS via `X-Gemini-Key` only for Gemini requests, and is wiped immediately when you tap **Log out** or close the tab.

---

## Step 1 — Push Repository to GitHub

1. Create a GitHub repository (public repos get GitHub Pages for free), e.g. `JapaneseReader`.
2. Push your local git repo:
   ```powershell
   git remote add origin https://github.com/<your-username>/JapaneseReader.git
   git push -u origin master
   ```
   *(Double-check that `.env` and `data/` are gitignored and never pushed.)*

---

## Step 2 — Create Free Turso Database (No Credit Card)

1. Sign up at [turso.tech](https://turso.tech) with your GitHub account.
2. Create a database (e.g., `japanese-reader`) in a region close to your Render region (e.g., Tokyo / US-West / US-East).
3. Copy two values from the Turso dashboard:
   - **Database URL:** `libsql://japanese-reader-<org>.turso.io`
   - **Auth Token:** click **Create Token** (Read & Write, never expires or long TTL).

---

## Step 3 — Deploy Backend API on Render Free (No Credit Card)

1. Sign up at [render.com](https://render.com) with your GitHub account.
2. Click **New +** → **Blueprint** (or **Web Service** → **Docker** using `Dockerfile.api`) and select your `JapaneseReader` repository.
   - `render.yaml` configures `plan: free`, `dockerfilePath: ./Dockerfile.api`, and `/api/health`.
3. Fill in the three secret environment variables on Render:
   - `TURSO_DATABASE_URL`: your `libsql://...` URL from Step 2
   - `TURSO_AUTH_TOKEN`: your Turso token from Step 2
   - `ALLOWED_ORIGINS`: `https://<your-github-username>.github.io` *(no trailing slash!)*
4. Leave `GEMINI_API_KEY` **unset** on Render so your key is never stored server-side.
5. Wait for the Docker build to finish (it pre-builds the ~22k common JMdict + KANJIDIC2 dictionary during build).
6. Copy your Render URL, e.g. `https://japanese-reader-api.onrender.com`, and verify `https://japanese-reader-api.onrender.com/api/health` returns `{"status":"ok","version":"0.2.0","dbDriver":"turso"}`.

---

## Step 4 — Enable GitHub Pages & Connect to Render

1. In your GitHub repo, open **Settings → Secrets and variables → Actions → Variables** tab:
   - Click **New repository variable**
   - **Name:** `API_BASE_URL`
   - **Value:** `https://japanese-reader-api.onrender.com` *(your exact Render URL, no trailing slash)*
2. Open **Settings → Pages**:
   - Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Open the **Actions** tab → **Deploy Angular Frontend to GitHub Pages** → **Run workflow** (or push any commit).
4. Once complete, your app is live at `https://<your-github-username>.github.io/JapaneseReader/`.

---

## Step 5 — Open on iPhone Safari & Save to Keychain + Home Screen

1. Open `https://<your-github-username>.github.io/JapaneseReader/` in **iPhone Safari**.
   - *(Note: if Render Free was asleep for >15 minutes, the first load takes ~45–60 seconds to wake up.)*
2. On the **First-run setup** screen:
   - Enter your chosen **Username** and paste your **Gemini API Key** (twice to confirm).
   - Tap **Create Account & Enter**.
   - When Safari asks **"Save Password?"**, tap **Save Password** so iPhone Keychain stores your Username + Gemini API Key securely with Face ID.
3. To install like a native app without the App Store:
   - Tap Safari's **Share** button → **Add to Home Screen** → **Add**.
4. Next time you open the app, tap the login fields and use **Face ID** to autofill from iPhone Keychain. Tapping **Log out** immediately wipes the session token and Gemini key from the browser.

---

## Rotating Your Gemini API Key Later

- **If you still have your current key:** open **Settings → Security — Rotate Gemini API Key**, enter current + new key, and update the saved password in iPhone Keychain when prompted.
- **If you already revoked your old key in AI Studio:** in Render → **Environment**, temporarily set `RESET_AUTH=true`, restart the service, then set `RESET_AUTH=false` again. Your articles, packs, and saved words in Turso stay completely intact—only the login hash is cleared so you can register your new key.
