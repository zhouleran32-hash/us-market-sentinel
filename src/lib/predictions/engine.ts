import type Database from "better-sqlite3";
import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import {
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
  loadQuantPromotionAuditLog,
  type QuantPromotionDecisionEntry,
} from "@/lib/quant/promotion";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { buildNearTermScenarios } from "@/lib/scenarios/near-term";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export interface HorizonStats {
  horizonLabel: "1M (10% DD)" | "3M (10% DD)" | "3M (20% DD)" | "6M (10% DD)" | "12M (20% DD)";
  resolvedCount: number;
  meanBrierScore: number | null;
  hitRatePct: number | null;
  avgPredictedProbPct: number | null;
}

export interface ReliabilityBinRow {
  binLabel: string;
  midpointPct: number;
  count: number;
  observedRatePct: number | null;
}

export interface PredictionLogEntryView {
  id: number;
  asOfDate: string;
  compositeScore: number;
  quantScore: number;
  spxLevel: number;
  qqqLevel: number | null;
  p10_1m: number;
  p10_3m: number;
  p20_3m: number;
  p10_6m: number;
  p20_12m: number;
  status: string;
  outcome1mReturnPct: number | null;
  outcome1mMaxDdPct: number | null;
  hit10_1m: boolean | null;
  outcome3mReturnPct: number | null;
  outcome3mMaxDdPct: number | null;
  hit10_3m: boolean | null;
  hit20_3m: boolean | null;
  outcome6mReturnPct: number | null;
  outcome6mMaxDdPct: number | null;
  hit10_6m: boolean | null;
  outcome12mReturnPct: number | null;
  outcome12mMaxDdPct: number | null;
  hit20_12m: boolean | null;
}

export interface UserPredictionView {
  id: number;
  createdAtUtc: string;
  asOfDate: string;
  horizonDays: number;
  callType: string;
  predictedProbPct: number;
  spxAtEntry: number;
  thesisNote: string;
  status: string;
  realizedReturnPct: number | null;
  realizedMaxDdPct: number | null;
  outcomeHit: boolean | null;
  brierScore: number | null;
  resolvedAtUtc: string | null;
}

export interface PredictionDashboardPayload {
  mode: "DEMO" | "LIVE";
  horizonStats: HorizonStats[];
  reliabilityBins: ReliabilityBinRow[];
  userMeanBrier: number | null;
  userResolvedCount: number;
  userHitRatePct: number | null;
  entries: PredictionLogEntryView[];
  userJournal: UserPredictionView[];
  quantPromotionStatus: {
    allowValidatedQuantSignals: boolean;
    updatedAtUtc: string | null;
    latestEvaluatedCount: number;
  };
  quantPromotionAudit: QuantPromotionDecisionEntry[];
}

function addDaysIso(baseDay: string, days: number): string {
  const ms = Date.parse(`${baseDay}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Evaluates realized forward return and maximum drawdown in S&P 500 across a future window.
 */
function measureForwardWindow(
  spxPts: Array<{ observedAt: string; value: number }>,
  startDate: string,
  entryClose: number,
  horizonCalendarDays: number
): { returnPct: number; maxDrawdownPct: number } | null {
  if (spxPts.length === 0 || entryClose <= 0) return null;
  const endTarget = addDaysIso(startDate, horizonCalendarDays);
  const latestDataDate = spxPts.at(-1)!.observedAt.slice(0, 10);
  if (latestDataDate < endTarget) return null;

  const windowPts = spxPts.filter((p) => {
    const d = p.observedAt.slice(0, 10);
    return d > startDate && d <= endTarget;
  });
  if (windowPts.length < 3) return null;

  const endVal = windowPts.at(-1)!.value;
  const minVal = Math.min(...windowPts.map((p) => p.value));
  return {
    returnPct: Number((((endVal - entryClose) / entryClose) * 100).toFixed(2)),
    maxDrawdownPct: Number((((minVal - entryClose) / entryClose) * 100).toFixed(2)),
  };
}

/**
 * Records today's prediction log entry idempotently by `asOfDate`.
 */
export function recordDailyPredictionSnapshot(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): void {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const risk = getRiskDashboardPayload({ db, sqlite });
  const phase3 = getPhase3CachedBundle({ db, sqlite });
  const phase4 = getPhase4CachedBundle({ db, sqlite });

  const spx =
    phase4.nearTerm.currentSpx ??
    (!options?.sqlite && getAppMode().mode === "DEMO"
      ? buildDemoHistorySeriesMap().get("yahoo:^GSPC")?.at(-1)?.value
      : loadAllSeriesPointsMap(sqlite).get("yahoo:^GSPC")?.at(-1)?.value) ??
    5800;

  const qqq = phase4.nearTerm.currentQqq ?? null;
  const activeBucket =
    phase3.calibration.buckets.find((b) => b.bucketId === phase3.calibration.currentBucketId) ??
    phase3.calibration.buckets[0];
  const findCellProb = (horizon: string, thresh: number, fallback: number) =>
    activeBucket?.cells.find((c) => c.horizon === horizon && c.thresholdPct === thresh)
      ?.tiltedProbPct ?? fallback;

  const probByCode: Record<string, number> = {};
  for (const s of phase4.nearTerm.scenarios) {
    probByCode[s.id] = s.probabilityPct;
  }

  db.insert(schema.predictionLog)
    .values({
      asOfDate: risk.current.asOfDate,
      loggedAtUtc: new Date().toISOString(),
      compositeScore: risk.current.compositeScore,
      quantScore: risk.current.quantScore,
      spxLevel: Number(spx.toFixed(2)),
      qqqLevel: qqq !== null ? Number(qqq.toFixed(2)) : null,
      p10_1m: Number(findCellProb("1m", 10, 12).toFixed(1)),
      p10_3m: Number(phase4.nearTerm.thresholds.reconciledSumCDE.toFixed(1)),
      p20_3m: Number(phase4.nearTerm.thresholds.reconciledSumDE.toFixed(1)),
      p10_6m: Number(findCellProb("6m", 10, 18).toFixed(1)),
      p20_12m: Number(findCellProb("12m", 20, 14).toFixed(1)),
      scenarioProbabilitiesJson: JSON.stringify(probByCode),
      status: "pending",
    })
    .onConflictDoNothing()
    .run();
}

/**
 * Seeds causally backdated monthly prediction_log entries across trailing 14 months when
 * fewer than 6 entries exist so 1M/3M/6M/12M resolutions and Brier scores are visible right away.
 */
export function backfillRecentPredictionHistory(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): number {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const existing = db.select().from(schema.predictionLog).all();
  if (existing.length >= 6) return 0;

  const pointsMap =
    !options?.sqlite && getAppMode().mode === "DEMO"
      ? buildDemoHistorySeriesMap()
      : loadAllSeriesPointsMap(sqlite);
  const spxPts = pointsMap.get("yahoo:^GSPC") ?? [];
  const qqqPts = pointsMap.get("yahoo:QQQ") ?? [];
  if (spxPts.length < 280) return 0;

  const phase3 = getPhase3CachedBundle({ db, sqlite });
  const latestMs = Date.parse(`${spxPts.at(-1)!.observedAt.slice(0, 10)}T00:00:00Z`);
  let inserted = 0;

  // Backfill every 30 days across trailing 390 days
  for (let daysBack = 390; daysBack >= 30; daysBack -= 30) {
    const targetDay = new Date(latestMs - daysBack * 86_400_000).toISOString().slice(0, 10);
    const pt = spxPts.filter((p) => p.observedAt.slice(0, 10) <= targetDay).at(-1) ?? null;
    if (!pt) continue;
    const evalDate = pt.observedAt.slice(0, 10);
    const qPt = qqqPts.filter((p) => p.observedAt.slice(0, 10) <= evalDate).at(-1);

    const truncated = new Map<string, Array<{ observedAt: string; value: number }>>();
    for (const [k, arr] of pointsMap.entries()) {
      const sub = arr.filter((p) => p.observedAt.slice(0, 10) <= evalDate);
      if (sub.length > 0) truncated.set(k, sub);
    }

    const risk = computeCompositeRiskFromSeriesMap(truncated, { asOfDate: evalDate });
    const near = buildNearTermScenarios({
      pointsMap: truncated,
      calibration: phase3.calibration,
      analogs: phase3.analogs,
      riskResult: risk,
      asOfDate: evalDate,
    });

    const probs: Record<string, number> = {};
    for (const s of near.scenarios) probs[s.id] = s.probabilityPct;

    const base1m10 = Math.min(85, Math.max(4, risk.compositeScore * 3.1));
    const base6m10 = Math.min(88, Math.max(8, risk.compositeScore * 4.4));
    const base12m20 = Math.min(80, Math.max(5, risk.compositeScore * 3.3));

    db.insert(schema.predictionLog)
      .values({
        asOfDate: evalDate,
        loggedAtUtc: `${evalDate}T21:05:00.000Z`,
        compositeScore: risk.compositeScore,
        quantScore: risk.quantScore,
        spxLevel: Number(pt.value.toFixed(2)),
        qqqLevel: qPt ? Number(qPt.value.toFixed(2)) : null,
        p10_1m: Number(base1m10.toFixed(1)),
        p10_3m: Number(near.thresholds.reconciledSumCDE.toFixed(1)),
        p20_3m: Number(near.thresholds.reconciledSumDE.toFixed(1)),
        p10_6m: Number(base6m10.toFixed(1)),
        p20_12m: Number(base12m20.toFixed(1)),
        scenarioProbabilitiesJson: JSON.stringify(probs),
        status: "pending",
      })
      .onConflictDoNothing()
      .run();
    inserted += 1;
  }

  return inserted;
}

/**
 * Automatically resolves every due model prediction (`prediction_log`) and personal prediction
 * (`user_predictions`) once its 1M/3M/6M/12M horizon passes against actual S&P 500 bars.
 */
export function resolveDuePredictions(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): { resolvedModelCount: number; resolvedUserCount: number } {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap =
    !options?.sqlite && getAppMode().mode === "DEMO"
      ? buildDemoHistorySeriesMap()
      : loadAllSeriesPointsMap(sqlite);
  const spxPts = (pointsMap.get("yahoo:^GSPC") ?? []).sort((a, b) =>
    a.observedAt.localeCompare(b.observedAt)
  );
  if (spxPts.length < 10) {
    return { resolvedModelCount: 0, resolvedUserCount: 0 };
  }

  const nowUtc = new Date().toISOString();
  let resolvedModelCount = 0;

  const modelRows = db.select().from(schema.predictionLog).all();
  for (const row of modelRows) {
    const w1m =
      row.hit10_1m === null ? measureForwardWindow(spxPts, row.asOfDate, row.spxLevel, 30) : null;
    const w3m =
      row.hit10_3m === null ? measureForwardWindow(spxPts, row.asOfDate, row.spxLevel, 90) : null;
    const w6m =
      row.hit10_6m === null ? measureForwardWindow(spxPts, row.asOfDate, row.spxLevel, 180) : null;
    const w12m =
      row.hit20_12m === null ? measureForwardWindow(spxPts, row.asOfDate, row.spxLevel, 365) : null;

    if (!w1m && !w3m && !w6m && !w12m) continue;

    const patch: Partial<typeof schema.predictionLog.$inferInsert> = {
      resolvedAtUtc: nowUtc,
    };

    if (w1m) {
      patch.outcome1mReturnPct = w1m.returnPct;
      patch.outcome1mMaxDdPct = w1m.maxDrawdownPct;
      patch.hit10_1m = w1m.maxDrawdownPct <= -10;
    }
    if (w3m) {
      patch.outcome3mReturnPct = w3m.returnPct;
      patch.outcome3mMaxDdPct = w3m.maxDrawdownPct;
      patch.hit10_3m = w3m.maxDrawdownPct <= -10;
      patch.hit20_3m = w3m.maxDrawdownPct <= -20;
    }
    if (w6m) {
      patch.outcome6mReturnPct = w6m.returnPct;
      patch.outcome6mMaxDdPct = w6m.maxDrawdownPct;
      patch.hit10_6m = w6m.maxDrawdownPct <= -10;
    }
    if (w12m) {
      patch.outcome12mReturnPct = w12m.returnPct;
      patch.outcome12mMaxDdPct = w12m.maxDrawdownPct;
      patch.hit20_12m = w12m.maxDrawdownPct <= -20;
    }

    const done12m = (patch.hit20_12m ?? row.hit20_12m) !== null;
    const done1m = (patch.hit10_1m ?? row.hit10_1m) !== null;
    patch.status = done12m ? "resolved" : done1m ? "partially_resolved" : "pending";

    db.update(schema.predictionLog).set(patch).where(eq(schema.predictionLog.id, row.id)).run();
    resolvedModelCount += 1;
  }

  let resolvedUserCount = 0;
  const userRows = db
    .select()
    .from(schema.userPredictions)
    .where(eq(schema.userPredictions.status, "pending"))
    .all();
  for (const row of userRows) {
    const win = measureForwardWindow(spxPts, row.asOfDate, row.spxAtEntry, row.horizonDays);
    if (!win) continue;

    let hit = false;
    if (row.callType === "drawdown_10pct") {
      hit = win.maxDrawdownPct <= -10;
    } else if (row.callType === "drawdown_20pct") {
      hit = win.maxDrawdownPct <= -20;
    } else {
      hit = win.returnPct > 0;
    }
    const p = Math.min(1, Math.max(0, row.predictedProbPct / 100));
    const y = hit ? 1 : 0;
    const brier = Number(((p - y) ** 2).toFixed(4));

    db.update(schema.userPredictions)
      .set({
        status: "resolved",
        realizedReturnPct: win.returnPct,
        realizedMaxDdPct: win.maxDrawdownPct,
        outcomeHit: hit,
        brierScore: brier,
        resolvedAtUtc: nowUtc,
      })
      .where(eq(schema.userPredictions.id, row.id))
      .run();
    resolvedUserCount += 1;
  }

  return { resolvedModelCount, resolvedUserCount };
}

function summarizeHorizon(
  rows: schema.PredictionLogRow[],
  label: HorizonStats["horizonLabel"],
  pickProb: (r: schema.PredictionLogRow) => number,
  pickHit: (r: schema.PredictionLogRow) => boolean | null
): HorizonStats {
  const valid = rows.filter((r) => pickHit(r) !== null);
  if (valid.length === 0) {
    return {
      horizonLabel: label,
      resolvedCount: 0,
      meanBrierScore: null,
      hitRatePct: null,
      avgPredictedProbPct: null,
    };
  }
  let brierSum = 0;
  let hits = 0;
  let predSum = 0;
  for (const r of valid) {
    const p = Math.min(1, Math.max(0, pickProb(r) / 100));
    const y = pickHit(r) ? 1 : 0;
    brierSum += (p - y) ** 2;
    hits += y;
    predSum += pickProb(r);
  }
  return {
    horizonLabel: label,
    resolvedCount: valid.length,
    meanBrierScore: Number((brierSum / valid.length).toFixed(4)),
    hitRatePct: Number(((hits / valid.length) * 100).toFixed(1)),
    avgPredictedProbPct: Number((predSum / valid.length).toFixed(1)),
  };
}

export function loadPredictionDashboardPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): PredictionDashboardPayload {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();

  backfillRecentPredictionHistory({ db, sqlite });
  recordDailyPredictionSnapshot({ db, sqlite });
  resolveDuePredictions({ db, sqlite });

  const entries = db
    .select()
    .from(schema.predictionLog)
    .orderBy(desc(schema.predictionLog.asOfDate))
    .limit(60)
    .all();

  const horizonStats: HorizonStats[] = [
    summarizeHorizon(
      entries,
      "1M (10% DD)",
      (r) => r.p10_1m,
      (r) => r.hit10_1m
    ),
    summarizeHorizon(
      entries,
      "3M (10% DD)",
      (r) => r.p10_3m,
      (r) => r.hit10_3m
    ),
    summarizeHorizon(
      entries,
      "3M (20% DD)",
      (r) => r.p20_3m,
      (r) => r.hit20_3m
    ),
    summarizeHorizon(
      entries,
      "6M (10% DD)",
      (r) => r.p10_6m,
      (r) => r.hit10_6m
    ),
    summarizeHorizon(
      entries,
      "12M (20% DD)",
      (r) => r.p20_12m,
      (r) => r.hit20_12m
    ),
  ];

  // Calibration Reliability Bins over all resolved 1M & 3M & 6M observations
  const obsPairs: Array<{ pred: number; y: number }> = [];
  for (const r of entries) {
    if (r.hit10_1m !== null) obsPairs.push({ pred: r.p10_1m, y: r.hit10_1m ? 1 : 0 });
    if (r.hit10_3m !== null) obsPairs.push({ pred: r.p10_3m, y: r.hit10_3m ? 1 : 0 });
    if (r.hit10_6m !== null) obsPairs.push({ pred: r.p10_6m, y: r.hit10_6m ? 1 : 0 });
  }

  const binRanges: Array<[string, number, number, number]> = [
    ["0–15%", 7.5, 0, 15],
    ["15–30%", 22.5, 15, 30],
    ["30–50%", 40, 30, 50],
    ["50–75%", 62.5, 50, 75],
    ["75–100%", 87.5, 75, 100.1],
  ];
  const reliabilityBins: ReliabilityBinRow[] = binRanges.map(
    ([binLabel, midpointPct, low, high]) => {
      const bucket = obsPairs.filter((o) => o.pred >= low && o.pred < high);
      return {
        binLabel,
        midpointPct,
        count: bucket.length,
        observedRatePct:
          bucket.length > 0
            ? Number(((bucket.reduce((s, o) => s + o.y, 0) / bucket.length) * 100).toFixed(1))
            : null,
      };
    }
  );

  const userJournal = db
    .select()
    .from(schema.userPredictions)
    .orderBy(desc(schema.userPredictions.id))
    .all();

  const resolvedUser = userJournal.filter((u) => u.status === "resolved");
  const userMeanBrier =
    resolvedUser.length > 0
      ? Number(
          (resolvedUser.reduce((s, u) => s + (u.brierScore ?? 0), 0) / resolvedUser.length).toFixed(
            4
          )
        )
      : null;
  const userHitRatePct =
    resolvedUser.length > 0
      ? Number(
          ((resolvedUser.filter((u) => u.outcomeHit).length / resolvedUser.length) * 100).toFixed(1)
        )
      : null;

  const promoSettings = getQuantPromotionSettings(db);
  const promoAudit = loadQuantPromotionAuditLog(db);
  const latestQuantRuns = loadLatestQuantRunsMap(db);

  return {
    mode: getAppMode().mode,
    horizonStats,
    reliabilityBins,
    userMeanBrier,
    userResolvedCount: resolvedUser.length,
    userHitRatePct,
    entries,
    userJournal,
    quantPromotionStatus: {
      allowValidatedQuantSignals: promoSettings.allowValidatedQuantSignals,
      updatedAtUtc: promoSettings.updatedAtUtc,
      latestEvaluatedCount: latestQuantRuns.size,
    },
    quantPromotionAudit: promoAudit,
  };
}
