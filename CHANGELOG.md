# Changelog

## [0.2.0] - 2026-11-25 (Phase 1: Data Layer, Live Market Feeds, Design Upgrade & Indicators)
### Added
- Expanded Drizzle SQLite schema (`series`, `series_points` composite PK for idempotent upserts, `raw_responses`, `provider_health`) and added `npm run backfill` CLI (`scripts/backfill-history.ts`).
- Built Zod-validated provider interfaces and adapters with retry/backoff, sanity ranges, and circuit breakers: `YahooMarketProvider` (`yahoo-finance2` v4) + `FinnhubFallbackProvider`, `FredMacroProvider` (with explicit percent→bps and millions→billions unit conversions), `Cboe` volatility CSV adapter (with GitHub `datasets/finance-vix` fallback and honest `N/A` for blocked Put/Call CSV), Robert Shiller `ie_data.xls` parser, SSGA SPY top-10 holdings `.xlsx` parser, SEC EDGAR `companyfacts` parser, and derived indicator calculations.
- Added in-process `node-cron` scheduler (`src/instrumentation.ts` + `src/lib/scheduler/index.ts`) and server API routes (`/api/indicators`, `/api/series/[id]`, `/api/health`, `/api/ingest/sync`, `/api/valuation/manual`).
- Upgraded Dashboard UI with TradingView `lightweight-charts`, live 8-card Market Pulse strip, manual Forward P/E / ERP form, full `/indicators` grid with `recharts` mini sparklines and Explain popovers, and `/health` provider monitor; removed Phase roadmap clutter from sidebar navigation.
- Added saved response fixtures and Vitest parser/idempotency/missing-key unit tests plus updated Playwright E2E checks.

## [0.1.0] - 2026-11-25 (Phase 0: Plan and Scaffold)
### Added
- Saved `AGENTS.md` and `SPEC.md` and initialized Git repository with `.gitignore` protecting `.env.local`, local SQLite files, and test artifacts.
- Scaffolded Next.js 16 (App Router, strict TypeScript), Tailwind CSS v4, `shadcn/ui`-style components, Drizzle ORM + `better-sqlite3`, Zod, Vitest, Playwright, ESLint, and Prettier.
- Implemented single-user password authentication (`/login`, `/api/auth/login`, `/api/auth/logout`, `src/proxy.ts`) with constant-time password verification, login rate limiting, and signed HTTP-only session cookies.
- Implemented `Asia/Hong_Kong` default timezone formatting with `America/New_York` toggle, persistent UI theme/timezone preferences in SQLite + cookies, and NYSE holiday & early-close market status calendar (`src/lib/time/market-hours.ts`).
- Added `DEMO` mode frozen fixture (`data/demo/sample-snapshot.json`) with Zod schema validation and built the responsive 14-route dashboard shell with persistent educational disclaimer.
- Added unit tests (Vitest) and end-to-end tests (Playwright) covering auth, market calendar, SQLite round-trip, and all 14 routes on desktop and mobile viewports.
