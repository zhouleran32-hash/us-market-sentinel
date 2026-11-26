import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

let cachedDb: BetterSQLite3Database<typeof schema> | null = null;
let cachedSqlite: Database.Database | null = null;

function ensureDbSchema(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS series (
      id TEXT PRIMARY KEY NOT NULL,
      provider TEXT NOT NULL,
      external_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      frequency TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      is_delayed INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS series_points (
      series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
      observed_at TEXT NOT NULL,
      value REAL NOT NULL,
      raw_unit TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (series_id, observed_at)
    );

    CREATE INDEX IF NOT EXISTS idx_series_points_series_obs
      ON series_points(series_id, observed_at DESC);

    CREATE TABLE IF NOT EXISTS raw_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      series_id TEXT,
      status_code INTEGER,
      fetched_at TEXT NOT NULL,
      payload_text TEXT,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS provider_health (
      provider TEXT PRIMARY KEY NOT NULL,
      status TEXT NOT NULL,
      last_attempt_at TEXT,
      last_success_at TEXT,
      last_failure_at TEXT,
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      circuit_open_until TEXT,
      last_latency_ms INTEGER,
      last_verified_date TEXT,
      details_json TEXT
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      as_of_date TEXT PRIMARY KEY NOT NULL,
      captured_at_utc TEXT NOT NULL,
      quant_score REAL NOT NULL,
      news_overlay REAL NOT NULL DEFAULT 0,
      composite_score REAL NOT NULL,
      band TEXT NOT NULL,
      confluence_adj REAL NOT NULL DEFAULT 0,
      relief_adj REAL NOT NULL DEFAULT 0,
      category_scores_json TEXT NOT NULL,
      indicator_details_json TEXT NOT NULL,
      weights_json TEXT NOT NULL,
      data_snapshot_hash TEXT,
      code_version TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_date
      ON snapshots(as_of_date DESC);

    CREATE TABLE IF NOT EXISTS crash_episodes (
      id TEXT PRIMARY KEY NOT NULL,
      label TEXT NOT NULL,
      source_basis TEXT NOT NULL,
      peak_date TEXT NOT NULL,
      trough_date TEXT NOT NULL,
      recovery_date TEXT,
      peak_price REAL NOT NULL,
      trough_price REAL NOT NULL,
      depth_pct REAL NOT NULL,
      days_down INTEGER NOT NULL,
      days_to_recovery INTEGER,
      peak_vector_json TEXT NOT NULL,
      trough_vector_json TEXT NOT NULL,
      cause_note TEXT NOT NULL,
      is_note_edited INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calibration_cache (
      id TEXT PRIMARY KEY NOT NULL,
      as_of_date TEXT NOT NULL,
      computed_at_utc TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenario_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      as_of_date TEXT NOT NULL UNIQUE,
      computed_at_utc TEXT NOT NULL,
      composite_score REAL NOT NULL,
      near_grind_higher REAL NOT NULL,
      near_choppy_range REAL NOT NULL,
      near_healthy_correction REAL NOT NULL,
      near_bear_leg REAL NOT NULL,
      near_crash REAL NOT NULL,
      medium_probabilities_json TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_scenario_snapshots_date
      ON scenario_snapshots(as_of_date DESC);

    CREATE TABLE IF NOT EXISTS news_stories (
      id TEXT PRIMARY KEY NOT NULL,
      cluster_hash TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      headline TEXT NOT NULL,
      snippet TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_type TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at_utc TEXT NOT NULL,
      fetched_at_utc TEXT NOT NULL,
      corroboration_count INTEGER NOT NULL DEFAULT 1,
      corroborating_sources_json TEXT NOT NULL,
      source_weight REAL NOT NULL DEFAULT 1
    );

    CREATE INDEX IF NOT EXISTS idx_news_stories_published
      ON news_stories(published_at_utc DESC);

    CREATE TABLE IF NOT EXISTS news_analysis (
      story_id TEXT PRIMARY KEY NOT NULL REFERENCES news_stories(id) ON DELETE CASCADE,
      content_hash TEXT NOT NULL,
      classifier_mode TEXT NOT NULL,
      event_type TEXT NOT NULL,
      direction_for_equities INTEGER NOT NULL,
      severity INTEGER NOT NULL,
      confidence REAL NOT NULL,
      time_horizon TEXT NOT NULL,
      is_new_information INTEGER NOT NULL,
      categories_touched_json TEXT NOT NULL,
      affected_tickers_json TEXT NOT NULL,
      affected_sectors_json TEXT NOT NULL,
      affected_indices_json TEXT NOT NULL,
      key_numbers_json TEXT NOT NULL,
      one_sentence_why TEXT NOT NULL,
      raw_impact_pts REAL NOT NULL,
      capped_impact_pts REAL NOT NULL,
      analyzed_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_briefings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      briefing_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      headline TEXT NOT NULL,
      markdown_body TEXT NOT NULL,
      generator_mode TEXT NOT NULL,
      facts_json TEXT NOT NULL,
      generated_at_utc TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefings_date_kind
      ON daily_briefings(briefing_date, kind);

    CREATE TABLE IF NOT EXISTS llm_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      called_at_utc TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      purpose TEXT NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      validation_status TEXT NOT NULL,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS holdings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker TEXT NOT NULL,
      shares REAL NOT NULL,
      cost_basis REAL NOT NULL,
      sector TEXT,
      note TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS equity_fundamentals (
      ticker TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sector TEXT NOT NULL DEFAULT 'Unknown',
      price REAL,
      trailing_pe REAL,
      forward_pe REAL,
      ev_ebitda REAL,
      peg_ratio REAL,
      fcf_yield_pct REAL,
      operating_margin_pct REAL,
      roe_pct REAL,
      debt_to_ebitda REAL,
      revenue_growth_pct REAL,
      next_earnings_date TEXT,
      beta REAL,
      market_cap REAL,
      atr14 REAL,
      sma50 REAL,
      sma200 REAL,
      high52w REAL,
      low52w REAL,
      ret12m_pct REAL,
      ret1m_pct REAL,
      realized_vol_20d_pct REAL,
      max_drawdown_1y_pct REAL,
      source_name TEXT NOT NULL,
      source_url TEXT,
      as_of_date TEXT NOT NULL,
      fetched_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS iv_history (
      symbol TEXT NOT NULL,
      as_of_date TEXT NOT NULL,
      spot_price REAL NOT NULL,
      atm_iv_pct REAL NOT NULL,
      vix_level REAL,
      source_name TEXT NOT NULL,
      fetched_at_utc TEXT NOT NULL,
      PRIMARY KEY (symbol, as_of_date)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS iv_history_symbol_date_idx
      ON iv_history(symbol, as_of_date);

    CREATE TABLE IF NOT EXISTS alert_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      metric_key TEXT NOT NULL,
      operator TEXT NOT NULL,
      threshold REAL NOT NULL,
      unit TEXT NOT NULL,
      cooldown_minutes INTEGER NOT NULL DEFAULT 720,
      severity TEXT NOT NULL DEFAULT 'warning',
      enabled INTEGER NOT NULL DEFAULT 1,
      channels_json TEXT NOT NULL,
      last_triggered_utc TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alert_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_code TEXT NOT NULL,
      rule_label TEXT NOT NULL,
      severity TEXT NOT NULL,
      metric_value REAL,
      threshold_value REAL,
      summary TEXT NOT NULL,
      channels_json TEXT NOT NULL,
      delivery_status_json TEXT NOT NULL,
      is_test INTEGER NOT NULL DEFAULT 0,
      triggered_at_utc TEXT NOT NULL,
      acknowledged_at_utc TEXT
    );

    CREATE TABLE IF NOT EXISTS prediction_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      as_of_date TEXT NOT NULL UNIQUE,
      logged_at_utc TEXT NOT NULL,
      composite_score REAL NOT NULL,
      quant_score REAL NOT NULL,
      spx_level REAL NOT NULL,
      qqq_level REAL,
      p10_1m REAL NOT NULL,
      p10_3m REAL NOT NULL,
      p20_3m REAL NOT NULL,
      p10_6m REAL NOT NULL,
      p20_12m REAL NOT NULL,
      scenario_probabilities_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      resolved_at_utc TEXT,
      outcome_1m_return_pct REAL,
      outcome_1m_max_dd_pct REAL,
      hit10_1m INTEGER,
      outcome_3m_return_pct REAL,
      outcome_3m_max_dd_pct REAL,
      hit10_3m INTEGER,
      hit20_3m INTEGER,
      outcome_6m_return_pct REAL,
      outcome_6m_max_dd_pct REAL,
      hit10_6m INTEGER,
      outcome_12m_return_pct REAL,
      outcome_12m_max_dd_pct REAL,
      hit20_12m INTEGER
    );

    CREATE TABLE IF NOT EXISTS user_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at_utc TEXT NOT NULL,
      as_of_date TEXT NOT NULL,
      horizon_days INTEGER NOT NULL,
      call_type TEXT NOT NULL,
      predicted_prob_pct REAL NOT NULL,
      spx_at_entry REAL NOT NULL,
      thesis_note TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      realized_return_pct REAL,
      realized_max_dd_pct REAL,
      outcome_hit INTEGER,
      brier_score REAL,
      resolved_at_utc TEXT
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time_hkt TEXT NOT NULL DEFAULT '20:30',
      category TEXT NOT NULL DEFAULT 'custom',
      ticker TEXT,
      impact_level TEXT NOT NULL DEFAULT 'medium',
      note TEXT,
      created_at_utc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quant_model_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_id TEXT NOT NULL,
      as_of_date TEXT NOT NULL,
      computed_at_utc TEXT NOT NULL,
      status TEXT NOT NULL,
      evidence_label TEXT NOT NULL,
      primary_value REAL,
      primary_unit TEXT NOT NULL DEFAULT '',
      params_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      reproducibility_json TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_quant_model_runs_model_time
      ON quant_model_runs (model_id, computed_at_utc DESC);
  `);

  // Idempotent Phase 8 column upgrades for existing local SQLite databases
  const snapshotCols = sqlite.prepare("PRAGMA table_info(snapshots)").all() as Array<{
    name: string;
  }>;
  const existingSnapshotColNames = new Set(snapshotCols.map((c) => c.name));
  if (!existingSnapshotColNames.has("data_snapshot_hash")) {
    sqlite.exec("ALTER TABLE snapshots ADD COLUMN data_snapshot_hash TEXT;");
  }
  if (!existingSnapshotColNames.has("code_version")) {
    sqlite.exec("ALTER TABLE snapshots ADD COLUMN code_version TEXT;");
  }
}

export function createDbConnection(dbPath: string): {
  db: BetterSQLite3Database<typeof schema>;
  sqlite: Database.Database;
} {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  ensureDbSchema(sqlite);
  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}

export function getDatabaseFilePath(): string {
  const dbPath = process.env.DATABASE_URL?.trim() || "./data/app.db";
  return dbPath === ":memory:"
    ? ":memory:"
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), dbPath);
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (cachedDb) return cachedDb;
  const resolved = getDatabaseFilePath();
  const { db, sqlite } = createDbConnection(resolved);
  cachedDb = db;
  cachedSqlite = sqlite;
  return cachedDb;
}

export function getSqlite(): Database.Database {
  getDb();
  if (!cachedSqlite) {
    throw new Error("SQLite instance unavailable.");
  }
  return cachedSqlite;
}

export function closeDb(): void {
  if (cachedSqlite) {
    cachedSqlite.close();
    cachedSqlite = null;
    cachedDb = null;
  }
}
