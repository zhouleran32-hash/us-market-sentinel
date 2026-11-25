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
  `);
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

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (cachedDb) return cachedDb;
  const dbPath = process.env.DATABASE_URL?.trim() || "./data/app.db";
  const resolved =
    dbPath === ":memory:"
      ? ":memory:"
      : path.resolve(/* turbopackIgnore: true */ process.cwd(), dbPath);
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
