# Third-Party Dependencies

All dependencies used by Crash-Risk Command Center are locally installed, audited, and use permissive open-source licenses (`MIT`, `ISC`, `BSD-3-Clause`, `Apache-2.0`, `NCSA`). No dependency collects brokerage credentials, executes live trades, or phones external proprietary signal services.

## JavaScript & TypeScript Runtime (`package.json`)

| Package                    | Version | License    | Purpose                                                                           |
| :------------------------- | :------ | :--------- | :-------------------------------------------------------------------------------- |
| `next`                     | 16.4.6  | MIT        | Full-stack React framework and App Router web server                              |
| `react` / `react-dom`      | 19.3.1  | MIT        | UI component rendering                                                            |
| `better-sqlite3`           | 13.2.0  | MIT        | Local single-file SQLite database engine                                          |
| `drizzle-orm`              | 0.45.4  | Apache-2.0 | Typed SQL query builder and SQLite schema layer                                   |
| `zod`                      | 4.6.7   | MIT        | Runtime schema validation on external market, news, and quant payloads            |
| `lightweight-charts`       | 5.3.0   | Apache-2.0 | Interactive financial price charts                                                |
| `recharts`                 | 3.11.1  | MIT        | Dashboard bar, line, calibration, and quant diagnostic charts                     |
| `three`                    | 0.187.0 | MIT        | WebGL 3D engine for lazy-loaded interactive surfaces in 3D Lab                    |
| `@react-three/fiber`       | 9.8.2   | MIT        | Declarative React 19 renderer wrapping `three`                                    |
| `@react-three/drei`        | 10.7.9  | MIT        | Damped OrbitControls and helpers for 3D Lab scenes                                |
| `katex`                    | 0.19.1  | MIT        | Local mathematical typesetting for Quant Lab equations                            |
| `node-cron`                | 4.6.0   | ISC        | In-process local scheduler for market ingestion, news, backups, and quant caching |
| `yahoo-finance2`           | 4.0.6   | MIT        | Free historical quotes and fundamentals adapter                                   |
| `xlsx`                     | 0.20.3  | Apache-2.0 | Parsing Robert Shiller Excel datasets (`ie_data.xls`)                             |
| `lucide-react`             | 1.80.0  | ISC        | Crisp accessible UI icons                                                         |
| `class-variance-authority` | 0.7.1   | Apache-2.0 | Type-safe component variant styling                                               |
| `clsx`                     | 2.1.1   | MIT        | Conditional Tailwind class joining                                                |
| `tailwind-merge`           | 3.7.1   | MIT        | Safe Tailwind class deduplication                                                 |

### JavaScript Development & Test Tooling

| Package                                                                                                                        | Version         | License    | Purpose                                                                                                     |
| :----------------------------------------------------------------------------------------------------------------------------- | :-------------- | :--------- | :---------------------------------------------------------------------------------------------------------- |
| `typescript`                                                                                                                   | 6.0.3           | Apache-2.0 | Strict compile-time type checking                                                                           |
| `vitest`                                                                                                                       | 4.1.12          | MIT        | Fast TypeScript unit and regression tests                                                                   |
| `@playwright/test`                                                                                                             | 1.65.1          | Apache-2.0 | End-to-end headless browser & layout verification                                                           |
| `tailwindcss` / `@tailwindcss/postcss`                                                                                         | 4.3.5           | MIT        | Utility CSS design system compilation                                                                       |
| `eslint` / `eslint-config-next`                                                                                                | 9.39.5 / 16.4.6 | MIT        | Static code quality checks                                                                                  |
| `prettier` / `prettier-plugin-tailwindcss`                                                                                     | 3.10.1 / 0.8.1  | MIT        | Consistent formatting across TypeScript and CSS                                                             |
| `drizzle-kit`                                                                                                                  | 0.31.11         | MIT        | Local SQLite schema tooling (`npm audit` notes transitive `esbuild` moderate alert confined to dev tooling) |
| `tsx`                                                                                                                          | 4.23.15         | MIT        | Running TypeScript maintenance scripts locally                                                              |
| `@types/katex`, `@types/three`, `@types/better-sqlite3`, `@types/node`, `@types/node-cron`, `@types/react`, `@types/react-dom` | pinned          | MIT        | TypeScript ambient declarations                                                                             |

## Python Quantitative Service (`/quant-service/pyproject.toml`)

All Python dependencies are managed locally inside `/quant-service/.venv` via `uv` and passed `pip-audit` with zero known vulnerabilities.

| Package       | Version | License                                    | Purpose                                                                                                      |
| :------------ | :------ | :----------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `fastapi`     | 0.165.0 | MIT                                        | Typed HTTP API serving experimental models to Next.js                                                        |
| `uvicorn`     | 0.54.0  | BSD-3-Clause                               | ASGI server hosting `/quant-service` locally on `127.0.0.1:8001`                                             |
| `pydantic`    | 2.14.4  | MIT                                        | Strict request/response validation inside Python                                                             |
| `numpy`       | 2.5.5   | BSD-3-Clause / MIT / 0BSD / Zlib / CC0-1.0 | Linear algebra, eigenvalues, random matrix bounds, and causal vector math                                    |
| `scipy`       | 1.18.1  | BSD-3-Clause (SciPy)                       | Pareto POT MLE (`genpareto`), Kendall trend test, optimization (`L-BFGS-B`, `Nelder-Mead`)                   |
| `pandas`      | 3.1.1   | BSD-3-Clause                               | Date alignment and rolling correlation matrices                                                              |
| `statsmodels` | 0.15.0  | BSD-3-Clause                               | Hamilton Markov Regime Switching (`MarkovRegression`) and Kalman Local Linear Trend (`UnobservedComponents`) |
| `arch`        | 9.0.0   | NCSA                                       | Asymmetric Student-t GJR-GARCH(1,1) volatility forecasting                                                   |
| `ruff`        | 0.17.6  | MIT                                        | Python linting and formatting (dev group)                                                                    |
| `pytest`      | 9.2.0   | MIT                                        | Synthetic parameter-recovery and no-look-ahead test suite (dev group)                                        |

## Rejected Candidate Packages (Phase 9 Scout Decisions)

- `vectorbt`: Excluded (`Commons Clause 1.0` non-permissive commercial restriction).
- `pykalman`: Excluded (legacy license Clause 2 consulting fee restriction; replaced by `statsmodels` state-space + closed-form Kalman recursion).
- `hmmlearn`: Replaced cleanly by `statsmodels.tsa.regime_switching.MarkovRegression` to avoid stale release risk.
