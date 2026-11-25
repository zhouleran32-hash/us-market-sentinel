import { desc, eq } from "drizzle-orm";
import {
  INDICATOR_TILES,
  LAST_ENDPOINT_AUDIT_DATE,
  SERIES_CATALOG,
  SERIES_MAP,
  type RiskCategory,
} from "@/config/series-catalog";
import { getDb, getSqlite } from "@/db";
import { providerHealth, rawResponses, settings, type ProviderHealthRow } from "@/db/schema";
import {
  sanitizeUrlSecrets,
  type NormalizedSeriesPayload,
  type ProviderName,
} from "@/lib/providers/types";
import type Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as schema from "@/db/schema";

const CIRCUIT_OPEN_MS = 15 * 60 * 1000;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const MANUAL_VALUATION_KEY = "manual_valuation_inputs";

export interface ManualValuationInputs {
  forwardPe: number | null;
  forwardPeAsOf: string | null;
  nextFedMoveOddsNote: string | null;
  updatedAt: string | null;
}

export interface IndicatorTileView {
  id: string;
  seriesId: string;
  label: string;
  category: RiskCategory;
  cadenceLabel: string;
  value: number | null;
  unit: string;
  change1d: number | null;
  change1w: number | null;
  change1m: number | null;
  asOfUtc: string | null;
  sourceName: string;
  sourceUrl: string;
  isDelayed: boolean;
  isEstimate: boolean;
  isStale: boolean;
  status: "fresh" | "stale" | "key_missing" | "unavailable";
  statusReason: string;
  isDashboardPulse: boolean;
  sparkline: Array<{ date: string; value: number }>;
  explain: {
    definition: string;
    whyItMatters: string;
    historicalContext: string;
  };
  risk?: {
    percentilePct: number | null;
    contributionPts: number;
    rawRisk01: number | null;
    warning: number;
    danger: number;
    direction: "higher_riskier" | "lower_riskier";
  };
}

/** Seed series catalog definitions into SQLite so foreign keys and /health always see every series. */
export function seedSeriesCatalog(
  db: BetterSQLite3Database<typeof schema> = getDb(),
  sqlite: Database.Database = getSqlite()
): void {
  const now = new Date().toISOString();
  const stmt = sqlite.prepare(`
    INSERT INTO series (
      id, provider, external_id, name, category, unit, frequency,
      source_name, source_url, is_delayed, last_verified_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      unit = excluded.unit,
      frequency = excluded.frequency,
      source_name = excluded.source_name,
      source_url = excluded.source_url,
      is_delayed = excluded.is_delayed,
      last_verified_at = excluded.last_verified_at,
      updated_at = excluded.updated_at
  `);

  const runTx = sqlite.transaction(() => {
    for (const item of SERIES_CATALOG) {
      stmt.run(
        item.seriesId,
        item.provider,
        item.externalId,
        item.name,
        item.category,
        item.unit,
        item.frequency,
        item.sourceName,
        item.sourceUrl,
        item.isDelayed ? 1 : 0,
        item.lastVerifiedAt,
        now
      );
    }
  });
  runTx();
  void db;
}

/**
 * Idempotently store normalized series metadata and points inside a transaction.
 * Duplicate timestamps update in-place via composite primary key (series_id, observed_at).
 */
export function upsertSeriesPayload(
  payload: NormalizedSeriesPayload,
  sqlite: Database.Database = getSqlite()
): number {
  const now = new Date().toISOString();
  const upsertSeriesStmt = sqlite.prepare(`
    INSERT INTO series (
      id, provider, external_id, name, category, unit, frequency,
      source_name, source_url, is_delayed, last_verified_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      unit = excluded.unit,
      frequency = excluded.frequency,
      source_name = excluded.source_name,
      source_url = excluded.source_url,
      is_delayed = excluded.is_delayed,
      last_verified_at = excluded.last_verified_at,
      updated_at = excluded.updated_at
  `);

  const upsertPointStmt = sqlite.prepare(`
    INSERT INTO series_points (series_id, observed_at, value, raw_unit, fetched_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(series_id, observed_at) DO UPDATE SET
      value = excluded.value,
      raw_unit = excluded.raw_unit,
      fetched_at = excluded.fetched_at
  `);

  const tx = sqlite.transaction(() => {
    upsertSeriesStmt.run(
      payload.seriesId,
      payload.provider,
      payload.externalId,
      payload.name,
      payload.category,
      payload.unit,
      payload.frequency,
      payload.sourceName,
      payload.sourceUrl,
      payload.isDelayed ? 1 : 0,
      payload.lastVerifiedAt,
      now
    );

    for (const pt of payload.points) {
      upsertPointStmt.run(payload.seriesId, pt.observedAt, pt.value, pt.rawUnit, now);
    }
  });

  tx();
  return payload.points.length;
}

export function recordRawResponse(
  capture: {
    provider: ProviderName | string;
    endpoint: string;
    seriesId?: string | null;
    statusCode?: number | null;
    payloadText?: string | null;
    errorMessage?: string | null;
  },
  db: BetterSQLite3Database<typeof schema> = getDb(),
  sqlite: Database.Database = getSqlite()
): void {
  db.insert(rawResponses)
    .values({
      provider: capture.provider,
      endpoint: sanitizeUrlSecrets(capture.endpoint),
      seriesId: capture.seriesId ?? null,
      statusCode: capture.statusCode ?? null,
      fetchedAt: new Date().toISOString(),
      payloadText: capture.payloadText ? capture.payloadText.slice(0, 8000) : null,
      errorMessage: capture.errorMessage ? sanitizeUrlSecrets(capture.errorMessage) : null,
    })
    .run();

  // Keep audit log bounded to the latest 400 rows so SQLite stays lean.
  sqlite.exec(`
    DELETE FROM raw_responses
    WHERE id NOT IN (SELECT id FROM raw_responses ORDER BY id DESC LIMIT 400);
  `);
}

export function isProviderCircuitOpen(
  provider: ProviderName,
  db: BetterSQLite3Database<typeof schema> = getDb()
): boolean {
  const row = db.select().from(providerHealth).where(eq(providerHealth.provider, provider)).get();
  if (!row?.circuitOpenUntil) return false;
  return new Date(row.circuitOpenUntil).getTime() > Date.now();
}

export function updateProviderHealth(
  update: {
    provider: ProviderName;
    ok: boolean;
    unconfigured?: boolean;
    latencyMs?: number;
    error?: string;
    details?: Record<string, unknown>;
  },
  db: BetterSQLite3Database<typeof schema> = getDb()
): void {
  const now = new Date().toISOString();
  const existing = db
    .select()
    .from(providerHealth)
    .where(eq(providerHealth.provider, update.provider))
    .get();

  if (update.unconfigured) {
    db.insert(providerHealth)
      .values({
        provider: update.provider,
        status: "unconfigured",
        lastAttemptAt: now,
        lastError: update.error ?? "API key not configured in .env.local",
        consecutiveFailures: 0,
        circuitOpenUntil: null,
        lastLatencyMs: update.latencyMs ?? 0,
        lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
        detailsJson: update.details ? JSON.stringify(update.details) : null,
      })
      .onConflictDoUpdate({
        target: providerHealth.provider,
        set: {
          status: "unconfigured",
          lastAttemptAt: now,
          lastError: update.error ?? "API key not configured in .env.local",
          consecutiveFailures: 0,
          circuitOpenUntil: null,
          lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
          detailsJson: update.details ? JSON.stringify(update.details) : null,
        },
      })
      .run();
    return;
  }

  if (update.ok) {
    db.insert(providerHealth)
      .values({
        provider: update.provider,
        status: "healthy",
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastFailureAt: existing?.lastFailureAt ?? null,
        lastError: null,
        consecutiveFailures: 0,
        circuitOpenUntil: null,
        lastLatencyMs: update.latencyMs ?? null,
        lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
        detailsJson: update.details ? JSON.stringify(update.details) : null,
      })
      .onConflictDoUpdate({
        target: providerHealth.provider,
        set: {
          status: "healthy",
          lastAttemptAt: now,
          lastSuccessAt: now,
          lastError: null,
          consecutiveFailures: 0,
          circuitOpenUntil: null,
          lastLatencyMs: update.latencyMs ?? null,
          lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
          detailsJson: update.details ? JSON.stringify(update.details) : null,
        },
      })
      .run();
    return;
  }

  const nextFailures = (existing?.consecutiveFailures ?? 0) + 1;
  const tripCircuit = nextFailures >= CIRCUIT_FAILURE_THRESHOLD;
  const openUntil = tripCircuit ? new Date(Date.now() + CIRCUIT_OPEN_MS).toISOString() : null;
  const cleanErr = update.error ? sanitizeUrlSecrets(update.error) : "Fetch failed";

  db.insert(providerHealth)
    .values({
      provider: update.provider,
      status: tripCircuit ? "open_circuit" : "degraded",
      lastAttemptAt: now,
      lastSuccessAt: existing?.lastSuccessAt ?? null,
      lastFailureAt: now,
      lastError: cleanErr,
      consecutiveFailures: nextFailures,
      circuitOpenUntil: openUntil,
      lastLatencyMs: update.latencyMs ?? null,
      lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
      detailsJson: update.details ? JSON.stringify(update.details) : null,
    })
    .onConflictDoUpdate({
      target: providerHealth.provider,
      set: {
        status: tripCircuit ? "open_circuit" : "degraded",
        lastAttemptAt: now,
        lastFailureAt: now,
        lastError: cleanErr,
        consecutiveFailures: nextFailures,
        circuitOpenUntil: openUntil,
        lastLatencyMs: update.latencyMs ?? null,
        lastVerifiedDate: LAST_ENDPOINT_AUDIT_DATE,
        detailsJson: update.details ? JSON.stringify(update.details) : null,
      },
    })
    .run();
}

export function getManualValuationInputs(
  db: BetterSQLite3Database<typeof schema> = getDb()
): ManualValuationInputs {
  const row = db.select().from(settings).where(eq(settings.key, MANUAL_VALUATION_KEY)).get();
  if (!row) {
    return {
      forwardPe: null,
      forwardPeAsOf: null,
      nextFedMoveOddsNote: null,
      updatedAt: null,
    };
  }
  try {
    return JSON.parse(row.valueJson) as ManualValuationInputs;
  } catch {
    return {
      forwardPe: null,
      forwardPeAsOf: null,
      nextFedMoveOddsNote: null,
      updatedAt: null,
    };
  }
}

export function saveManualValuationInputs(
  inputs: Omit<ManualValuationInputs, "updatedAt">,
  db: BetterSQLite3Database<typeof schema> = getDb()
): ManualValuationInputs {
  const saved: ManualValuationInputs = {
    ...inputs,
    updatedAt: new Date().toISOString(),
  };
  db.insert(settings)
    .values({
      key: MANUAL_VALUATION_KEY,
      valueJson: JSON.stringify(saved),
      updatedAt: saved.updatedAt!,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        valueJson: JSON.stringify(saved),
        updatedAt: saved.updatedAt!,
      },
    })
    .run();
  return saved;
}

export function loadAllSeriesPointsMap(
  sqlite: Database.Database = getSqlite()
): Map<string, Array<{ observedAt: string; value: number }>> {
  const rows = sqlite
    .prepare(
      `SELECT series_id AS seriesId, observed_at AS observedAt, value FROM series_points ORDER BY observed_at ASC`
    )
    .all() as Array<{ seriesId: string; observedAt: string; value: number }>;

  const map = new Map<string, Array<{ observedAt: string; value: number }>>();
  for (const row of rows) {
    const arr = map.get(row.seriesId);
    if (arr) {
      arr.push({ observedAt: row.observedAt, value: row.value });
    } else {
      map.set(row.seriesId, [{ observedAt: row.observedAt, value: row.value }]);
    }
  }
  return map;
}

function findReferenceValue(
  points: Array<{ observedAt: string; value: number }>,
  latestTimeMs: number,
  targetDaysBack: number
): number | null {
  if (points.length < 2) return null;
  if (targetDaysBack === 1) {
    return points.at(-2)?.value ?? null;
  }
  const cutoffMs = latestTimeMs - targetDaysBack * 24 * 60 * 60 * 1000;
  let candidate: number | null = null;
  for (let i = points.length - 2; i >= 0; i -= 1) {
    const t = new Date(points[i]!.observedAt).getTime();
    if (t <= cutoffMs) {
      candidate = points[i]!.value;
      break;
    }
  }
  return candidate;
}

export function buildIndicatorTilesFromSeriesMap(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  options: { hasFredKey: boolean; nowMs?: number }
): IndicatorTileView[] {
  const nowMs = options.nowMs ?? Date.now();

  return INDICATOR_TILES.map((tile) => {
    const meta = SERIES_MAP.get(tile.seriesId)!;
    const pts = pointsMap.get(tile.seriesId) ?? [];
    const latest = pts.at(-1);

    if (!latest) {
      const isFredMissing = meta.provider === "fred" && !options.hasFredKey;
      const isDerivedNeedsFred =
        (tile.seriesId === "derived:HY_IG_GAP" ||
          tile.seriesId === "derived:NET_LIQUIDITY" ||
          tile.seriesId === "derived:CPI_YOY" ||
          tile.seriesId === "derived:CORE_PCE_YOY") &&
        !options.hasFredKey;

      const keyMissing = isFredMissing || isDerivedNeedsFred;
      return {
        id: tile.id,
        seriesId: tile.seriesId,
        label: tile.label,
        category: tile.category,
        cadenceLabel: tile.cadenceLabel,
        value: null,
        unit: meta.unit,
        change1d: null,
        change1w: null,
        change1m: null,
        asOfUtc: null,
        sourceName: meta.sourceName,
        sourceUrl: meta.sourceUrl,
        isDelayed: meta.isDelayed,
        isEstimate: Boolean(tile.isEstimate),
        isStale: true,
        status: keyMissing ? "key_missing" : "unavailable",
        statusReason: keyMissing
          ? "Set FRED_API_KEY in .env.local to populate this official Fed series."
          : tile.seriesId === "derived:EQUITY_RISK_PREMIUM"
            ? "Enter Forward P/E in Valuation Inputs below to calculate ERP."
            : tile.seriesId === "cboe:PUT_CALL"
              ? "CBOE static Put/Call CSV is blocked/unavailable (honest N/A)."
              : "Not yet fetched — click Sync Data Now to populate.",
        isDashboardPulse: Boolean(tile.isDashboardPulse),
        sparkline: [],
        explain: tile.explain,
      };
    }

    const latestMs = new Date(latest.observedAt).getTime();
    const ageHours = (nowMs - latestMs) / (1000 * 60 * 60);
    const isStale = ageHours > meta.staleAfterHours;

    const prev1d = findReferenceValue(pts, latestMs, 1);
    const prev1w = findReferenceValue(pts, latestMs, 7);
    const prev1m = findReferenceValue(pts, latestMs, 30);

    const delta = (prev: number | null) =>
      prev === null ? null : Math.round((latest.value - prev) * 10_000) / 10_000;

    return {
      id: tile.id,
      seriesId: tile.seriesId,
      label: tile.label,
      category: tile.category,
      cadenceLabel: tile.cadenceLabel,
      value: latest.value,
      unit: meta.unit,
      change1d: delta(prev1d),
      change1w: delta(prev1w),
      change1m: delta(prev1m),
      asOfUtc: latest.observedAt,
      sourceName: meta.sourceName,
      sourceUrl: meta.sourceUrl,
      isDelayed: meta.isDelayed,
      isEstimate: Boolean(tile.isEstimate),
      isStale,
      status: isStale ? "stale" : "fresh",
      statusReason: isStale
        ? `Last data point is ${Math.round(ageHours)}h old (threshold ${meta.staleAfterHours}h).`
        : meta.isDelayed
          ? "Live feed (15m delayed)"
          : "Fresh",
      isDashboardPulse: Boolean(tile.isDashboardPulse),
      sparkline: pts.slice(-30).map((p) => ({
        date: p.observedAt.slice(0, 10),
        value: p.value,
      })),
      explain: tile.explain,
    };
  });
}

export function loadSeriesRange(
  seriesId: string,
  range: "1M" | "6M" | "1Y" | "5Y" | "MAX" = "1Y",
  sqlite: Database.Database = getSqlite()
): Array<{ time: string; value: number }> {
  const daysMap: Record<typeof range, number | null> = {
    "1M": 31,
    "6M": 185,
    "1Y": 366,
    "5Y": 1826,
    MAX: null,
  };
  const days = daysMap[range];
  const cutoff =
    days !== null ? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() : "1800-01-01";

  const rows = sqlite
    .prepare(
      `SELECT observed_at AS observedAt, value FROM series_points
       WHERE series_id = ? AND observed_at >= ?
       ORDER BY observed_at ASC`
    )
    .all(seriesId, cutoff) as Array<{ observedAt: string; value: number }>;

  return rows.map((r) => ({
    time: r.observedAt.slice(0, 10),
    value: r.value,
  }));
}

export function loadHealthDashboardData(
  db: BetterSQLite3Database<typeof schema> = getDb(),
  sqlite: Database.Database = getSqlite()
): {
  providers: ProviderHealthRow[];
  recentLogs: Array<typeof rawResponses.$inferSelect>;
  seriesPointCount: number;
  populatedSeriesCount: number;
  totalCatalogSeries: number;
} {
  const providers = db.select().from(providerHealth).all();
  const recentLogs = db.select().from(rawResponses).orderBy(desc(rawResponses.id)).limit(25).all();

  const counts = sqlite
    .prepare(
      `SELECT COUNT(*) AS totalPoints, COUNT(DISTINCT series_id) AS populatedSeries FROM series_points`
    )
    .get() as { totalPoints: number; populatedSeries: number } | undefined;

  return {
    providers,
    recentLogs,
    seriesPointCount: counts?.totalPoints ?? 0,
    populatedSeriesCount: counts?.populatedSeries ?? 0,
    totalCatalogSeries: SERIES_CATALOG.length,
  };
}
