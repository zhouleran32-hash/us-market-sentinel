# Changelog

## [0.1.0] - 2026-11-25 (Phase 0: Plan and Scaffold)
### Added
- Saved `AGENTS.md` and `SPEC.md` and initialized Git repository with `.gitignore` protecting `.env.local`, local SQLite files, and test artifacts.
- Scaffolded Next.js 16 (App Router, strict TypeScript), Tailwind CSS v4, `shadcn/ui`-style components, Drizzle ORM + `better-sqlite3`, Zod, Vitest, Playwright, ESLint, and Prettier.
- Implemented single-user password authentication (`/login`, `/api/auth/login`, `/api/auth/logout`, `src/proxy.ts`) with constant-time password verification, login rate limiting, and signed HTTP-only session cookies.
- Implemented `Asia/Hong_Kong` default timezone formatting with `America/New_York` toggle, persistent UI theme/timezone preferences in SQLite + cookies, and NYSE holiday & early-close market status calendar (`src/lib/time/market-hours.ts`).
- Added `DEMO` mode frozen fixture (`data/demo/sample-snapshot.json`) with Zod schema validation and built the responsive 14-route dashboard shell with persistent educational disclaimer.
- Added unit tests (Vitest) and end-to-end tests (Playwright) covering auth, market calendar, SQLite round-trip, and all 14 routes on desktop and mobile viewports.
