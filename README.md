# Crash-Risk Command Center

A personal, single-user web dashboard for monitoring US stock-market crash risk, historical base rates, forward scenarios, news intelligence, and defined-risk opportunities.

> **Educational Tool Only:** This app organizes market data and historical base rates for educational research. It is **not** financial advice and cannot predict crashes. Never connect a brokerage account or share personal credentials.

---

## Plain-English Setup (From Scratch)

### 1. Make sure Node.js is installed

Open **Terminal** inside this `Stock monitor` folder and check that Node.js (v20 or newer) is available:

```bash
node -v
```

### 2. Install the app packages

```bash
npm install
```

### 3. Create your private password file (`.env.local`)

Copy the example settings file to `.env.local`:

```bash
cp .env.example .env.local
```

Open `.env.local` in a text editor and update these two lines at the top:

- **`APP_PASSWORD`**: Pick any strong password you want to type to unlock your dashboard.
- **`SESSION_SECRET`**: Replace with any long random string (at least 16 characters; 32+ is better). You can generate one in Terminal with:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

_(You do **not** need any market-data or AI API keys to run in `DEMO` mode.)_

### 4. Start the dashboard

```bash
npm run dev
```

Open your browser to **http://localhost:3000**, enter your `APP_PASSWORD`, and explore every screen in `DEMO` mode.

---

## Helpful Commands

| Command                | What it does                                                  |
| :--------------------- | :------------------------------------------------------------ |
| `npm run dev`          | Starts the app locally on `http://localhost:3000`             |
| `npm run build`        | Builds a production-optimized bundle                          |
| `npm run lint`         | Checks code style and common mistakes                         |
| `npm run typecheck`    | Verifies strict TypeScript types                              |
| `npm run format:check` | Checks code formatting with Prettier                          |
| `npm test`             | Runs unit tests (Vitest)                                      |
| `npm run test:e2e`     | Runs browser tests across all pages in DEMO mode (Playwright) |

---

## Build Phases Status

- **Phase 0 (Complete):** Project scaffold, SQLite + Drizzle, single-user password lock, HKT/ET market hours & NYSE calendar, DEMO mode fixture, and 14-page app shell.
- **Phases 1–7:** Data ingestion, risk engine, historical analogs & probability calibration, scenarios & Stress Lab, news intelligence, opportunities & Payoff Lab, alerts & hosting.
