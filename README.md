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

### 4. Zero-Key Live Feeds (+ Optional `FRED_API_KEY`)

All core data sources now work **without API keys**: Yahoo Finance (15m delayed), CBOE volatility, Robert Shiller CAPE (1871+), SSGA SPY concentration, and Federal Reserve macro/credit series via official `fredgraph.csv` public endpoints (`35/35` series). Optionally add a free `FRED_API_KEY` from [fred.stlouisfed.org](https://fred.stlouisfed.org/) in `.env.local` to use the JSON API directly.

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
- **Phase 2 (Complete):** Full 0–10 Crash-Risk Engine (`/src/config/indicators.ts`, `/src/lib/risk/`), 9 risk pillars, normalization/velocity/missing-data/confluence/relief scoring, SQLite `snapshots` history, Dashboard Hero Gauge & What-Changed Waterfall, `/risk` Risk Breakdown with reproducible "Show the Math" audit panel, and `/settings` Category Weight Editor with presets and persistence.
- **Phase 3 (Complete):** Long-history backfill (`1871+` Shiller, `1950+` S&P 500, `1990+` FRED `VIXCLS` & macro series), automated `>=15%` crash episode detector with editable notes, expanding-window `>=60` trading-day Historical Analog engine, no-look-ahead Core calibration model (`1990+`) with block-bootstrap uncertainty ranges, Headline Drawdown Probability Cards on Dashboard, `/history` ("Are conditions similar?"), and `/methodology` (Reliability Curve & ROC/AUC).
- **Phase 4 (Complete):** Forward Scenarios Engine (`A–E` Near-Term probabilities summing to 100%, Medium-Term soft-max drivers, 1871+ Shiller CAPE Real Return deciles), side-by-side Analog vs 10,000-path Monte Carlo fan charts, Stress Lab + Reverse Stress Test, and `/scenarios`.
- **Phase 5 (Complete):** Automated News Intelligence (Fed/BLS/BEA/SEC 8-K/Google News/Yahoo RSS), deduplication, prompt-injection defense, schema-validated classifier with lexicon fallback, `±0.25 / ±0.75 / ±1.50` safety caps, `7D vs 30D` narrative Z-scores, Daily Briefings, `/news`, and Dashboard With News / Quant Only toggle.
- **Phase 6 (Complete):** 7-Factor Equity Screener (`Quality, Value, Growth, Trend, Safety, Pullback, Catalyst`), regime-adaptive defensive switching, strictly defined-risk options (Level 1 / confirmed Level 2, zero naked short options or 0DTE), Offline Black-Scholes Payoff Lab (`/opportunities`), and local-only Portfolio Stress Test & Put-Spread Hedge Assistant (`/portfolio`).
- **Phase 7 (Complete):** Configurable macro/risk Alert Rules (`Telegram`, `Resend Email`, `In-App`, quiet hours, cooldowns), DST-aware Morning/Pre-Open Briefings, Automated Daily Prediction Log & Brier Calibration (`/prediction-log`), Macro & Earnings Calendar (`/calendar`), automated nightly SQLite backups + JSON/CSV Export/Import (`/settings`), and Verified Always-On Hosting Options (`Railway`, `Render`, `Vercel + External DB`).
