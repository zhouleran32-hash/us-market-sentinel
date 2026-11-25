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

### 4. (Optional) Add your free FRED API key for Fed credit & macro data

Yahoo Finance (15m delayed), CBOE volatility, Robert Shiller CAPE, and SSGA SPY holdings run live with **zero API keys**. To populate Federal Reserve credit spreads, Treasury curves, labor, and liquidity series, get a free key at [fred.stlouisfed.org](https://fred.stlouisfed.org/) and set `FRED_API_KEY=` in `.env.local`.

### 5. Load initial historical data (optional, or click "Sync Live Data" in the app)

```bash
npm run backfill
```

### 6. Start the dashboard

```bash
npm run dev
```

Open your browser to **http://localhost:3000**, enter your `APP_PASSWORD`, and view live market tiles, interactive charts, `/indicators`, and `/health`.

_(To test offline with frozen sample fixtures instead, set `APP_MODE=demo` in `.env.local`.)_

---

## Helpful Commands

| Command                | What it does                                                          |
| :--------------------- | :-------------------------------------------------------------------- |
| `npm run dev`          | Starts the app locally on `http://localhost:3000`                     |
| `npm run build`        | Builds a production-optimized bundle                                  |
| `npm run lint`         | Checks code style and common mistakes                                 |
| `npm run typecheck`    | Verifies strict TypeScript types                                      |
| `npm run format:check` | Checks code formatting with Prettier                                  |
| `npm test`             | Runs unit tests (Vitest)                                              |
| `npm run backfill`     | Downloads historical market, CBOE, Shiller, and FRED data into SQLite |
| `npm run test:e2e`     | Runs browser tests across all pages in DEMO mode (Playwright)         |

---

## Build Phases Status

- **Phase 0 (Complete):** Project scaffold, SQLite + Drizzle, single-user password lock, HKT/ET market hours & NYSE calendar, DEMO mode fixture, and 14-page app shell.
- **Phase 1 (Complete):** Live Yahoo, CBOE, Shiller, SSGA, SEC EDGAR, and FRED adapters with fallbacks, circuit breakers, idempotent SQLite storage, scheduler, TradingView & Recharts visualizations, `/indicators`, and `/health`.
- **Phases 2–7:** Risk engine, historical analogs & probability calibration, scenarios & Stress Lab, news intelligence, opportunities & Payoff Lab, alerts & hosting.
