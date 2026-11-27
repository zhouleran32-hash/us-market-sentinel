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

### 6. Start the web dashboard (Terminal 1)

```bash
npm run dev
```

Open your browser to **`http://localhost:3000`** _(make sure it starts with `http://`, not `https://`)_, enter your `APP_PASSWORD`, and explore all views including **Dashboard**, **Indicators**, **Quant Lab**, **3D Lab**, and **Strategy Lab**.

_(For fastest everyday production speed after building: `npm run build && npm run start`. To test offline with bundled sample fixtures instead, set `APP_MODE=demo` in `.env.local`.)_

### 7. Optional: Start the Python Quant Service (Terminal 2)

The 10 experimental models under `/quant-lab` run in a separate local Python 3.12 microservice powered by [`uv`](https://docs.astral.sh/uv/). **The main Next.js dashboard keeps working cleanly even when Terminal 2 is closed**, serving the last cached model fits from SQLite and showing a status banner.

First-time setup inside `quant-service`:

```bash
cd quant-service
uv sync
```

Start the Quant Service whenever you want to recompute models or run live fits:

```bash
cd quant-service
uv run uvicorn app.main:app --host 127.0.0.1 --port 8001
```

---

## Helpful Commands

| Command                                   | What it does                                                          |
| :---------------------------------------- | :-------------------------------------------------------------------- |
| `npm run dev`                             | Starts the Next.js app locally on `http://localhost:3000`             |
| `npm run build`                           | Builds a production-optimized bundle                                  |
| `npm run start`                           | Serves the production build on `http://localhost:3000`                |
| `npm run lint`                            | Checks code style and React/TypeScript linting rules                  |
| `npm run typecheck`                       | Verifies strict TypeScript types                                      |
| `npm run format:check`                    | Checks code formatting with Prettier                                  |
| `npm test`                                | Runs all Vitest unit and integration tests                            |
| `npm run backfill`                        | Downloads historical market, CBOE, Shiller, and FRED data into SQLite |
| `npm run test:e2e`                        | Runs Playwright browser tests across desktop & mobile in DEMO mode    |
| `cd quant-service && uv run pytest`       | Runs Python synthetic parameter recovery & no-look-ahead tests        |
| `cd quant-service && uv run ruff check .` | Runs Python code quality checks                                       |

---

## Build Phases Status

- **Phase 0 (Complete):** Project scaffold, SQLite + Drizzle, single-user password lock, HKT/ET market hours & NYSE calendar, DEMO mode fixture, and app shell.
- **Phase 1 (Complete):** Live Yahoo, CBOE, Shiller, SSGA, SEC EDGAR, and FRED adapters with fallbacks, circuit breakers, idempotent SQLite storage, scheduler, TradingView & Recharts visualizations, `/indicators`, and `/health`.
- **Phase 2 (Complete):** Full 0–10 Crash-Risk Engine, 9 risk pillars, normalization/velocity/missing-data/confluence/relief scoring, SQLite `snapshots` history, Dashboard Hero Gauge & What-Changed Waterfall, `/risk` Risk Breakdown, and `/settings` Category Weight Editor.
- **Phase 3 (Complete):** Long-history backfill (`1871+` Shiller, `1950+` S&P 500, `1990+` FRED `VIXCLS` & macro series), automated `>=15%` crash episode detector with editable notes, expanding-window Historical Analog engine, no-look-ahead Core calibration model (`1990+`) with block-bootstrap uncertainty ranges, `/history`, and `/methodology`.
- **Phase 4 (Complete):** Forward Scenarios Engine (`A–E` Near-Term probabilities, Medium-Term drivers, 1871+ Shiller CAPE deciles), side-by-side Analog vs 10,000-path Monte Carlo fan charts, Stress Lab + Reverse Stress Test, and `/scenarios`.
- **Phase 5 (Complete):** Automated News Intelligence (Fed/BLS/BEA/SEC 8-K/Google News/Yahoo RSS), deduplication, prompt-injection defense, schema-validated classifier with lexicon fallback, `±0.25 / ±0.75 / ±1.50` safety caps, `7D vs 30D` narrative Z-scores, Daily Briefings, `/news`, and Dashboard With News / Quant Only toggle.
- **Phase 6 (Complete):** 7-Factor Equity Screener, regime-adaptive defensive switching, strictly defined-risk options (zero naked short options or 0DTE), Offline Black-Scholes Payoff Lab (`/opportunities`), and local-only Portfolio Stress Test & Put-Spread Hedge Assistant (`/portfolio`).
- **Phase 7 (Complete):** Configurable macro/risk Alert Rules (`Telegram`, `Resend Email`, `In-App`, quiet hours, cooldowns), DST-aware Morning/Pre-Open Briefings, Automated Daily Prediction Log & Brier Calibration (`/prediction-log`), Macro & Earnings Calendar (`/calendar`), automated nightly SQLite backups + JSON/CSV Export/Import (`/settings`), and Hosting Guide.
- **Phase 8 (Complete):** Design System v2 (`>=14px` body typography, tabular numerals, Simple/Detailed mode switch, `'What this page says today'` summaries, automated WCAG contrast checks) plus `/audit` Data Audit (Shiller CAPE nowcast backtest, independent cross-checks, and model sanity rules).
- **Phase 9 (Complete):** Permissive third-party repo scouting and dual-service Python + Next.js architecture verification (`THIRD_PARTY.md`).
- **Phase 10 (Complete):** Python 3.12 `/quant-service` + `/quant-lab` featuring all 10 Core experimental econometric and physics models (`GJR-GARCH`, `Markov Switching`, `LPPLS`, `Critical Slowing Down`, `Absorption Ratio`, `EVT POT`, `Kalman Filter`, `OU Mean Reversion`, `Hurst DFA`, `Hawkes`), KaTeX equations + LaTeX Symbol Definitions, and expanding walk-forward evidence tests.
- **Phase 11 (Complete):** Lazy-loaded interactive `/3d-lab` featuring all 7 scenes (Crash-Probability Landscape with strict `< 15` observation masking, SVI Implied Volatility Surface, 11-tenor Treasury Yield Curve + PCA, Fokker-Planck Path Cloud, Market Coupling Bars, Phase Space Trajectory, and Payoff Lab Option Value Surface) plus automatic interactive 2D fallbacks.
- **Phase 12 (Complete):** `/strategy-lab` backtesting rules (`SPY` & `QQQ`) against Buy and Hold with transaction costs and walk-forward folds, Dashboard Quant Consensus strip, optional Quant Lab alert rules (off by default), Settings promotion switch (`±0.50` cap) with `(a)–(c)` validation gates, Methodology scorecard, Prediction Log audit trail, and final QA.
