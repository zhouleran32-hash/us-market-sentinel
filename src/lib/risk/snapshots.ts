import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import {
  getManualValuationInputs,
  loadAllSeriesPointsMap,
  type IndicatorTileView,
  type ManualValuationInputs,
} from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getActiveNewsOverlayForRisk } from "@/lib/news/pipeline";
import {
  evaluateQuantPromotion,
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
} from "@/lib/quant/promotion";
import type { CalibrationReport } from "@/lib/risk/calibration";
import { evaluateModelSanityRules, saveSanityAuditReport } from "@/lib/risk/sanity";
import {
  computeCompositeRiskFromSeriesMap,
  type CompositeRiskResult,
  type ScoredCategoryDetail,
  type ScoredIndicatorDetail,
} from "@/lib/risk/scoring";
import type { CategoryWeights } from "@/config/risk-weights";
import { getCategoryWeights } from "@/lib/risk/weights";
import type { NearTermScenarioReport } from "@/lib/scenarios/types";

export interface CategoryContributionDelta {
  categoryId: string;
  label: string;
  currentPts: number;
  previousPts: number;
  deltaPts: number;
}

export interface IndicatorContributionDelta {
  id: string;
  label: string;
  category: string;
  currentPts: number;
  previousPts: number;
  deltaPts: number;
  currentValue: number | null;
  previousValue: number | null;
  unit: string;
}

export interface RiskSnapshotHistoryPoint {
  date: string;
  compositeScore: number;
  quantScore: number;
  band: string;
}

export interface RiskDashboardPayload {
  mode: "DEMO" | "LIVE";
  current: CompositeRiskResult;
  coreScore?: number | null;
  dataSnapshotHash?: string;
  codeVersion?: string;
  deltas: {
    change1d: number | null;
    change1w: number | null;
    change1m: number | null;
    prev1dDate: string | null;
    prev1wDate: string | null;
    prev1mDate: string | null;
  };
  waterfall1d: CategoryContributionDelta[];
  waterfall1w: CategoryContributionDelta[];
  topMovers1d: IndicatorContributionDelta[];
  topMovers1w: IndicatorContributionDelta[];
  history: RiskSnapshotHistoryPoint[];
}

let cachedCodeVersion: string | null = null;

export function getAppCodeVersion(): string {
  if (cachedCodeVersion) return cachedCodeVersion;
  let pkgVersion = "0.1.0";
  let gitShort = "local";
  try {
    const pkgPath = path.resolve(process.cwd(), "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
    if (pkg.version) pkgVersion = pkg.version;
    const headPath = path.resolve(process.cwd(), ".git/HEAD");
    if (fs.existsSync(headPath)) {
      const head = fs.readFileSync(headPath, "utf8").trim();
      if (head.startsWith("ref: ")) {
        const refPath = path.resolve(process.cwd(), ".git", head.slice(5).trim());
        if (fs.existsSync(refPath)) {
          gitShort = fs.readFileSync(refPath, "utf8").trim().slice(0, 7);
        }
      } else {
        gitShort = head.slice(0, 7);
      }
    }
  } catch {
    // Safe fallback if running outside git checkout.
  }
  cachedCodeVersion = `${pkgVersion}+${gitShort}`;
  return cachedCodeVersion;
}

export function computeDataSnapshotHash(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  weights: CategoryWeights,
  manualValuation: ManualValuationInputs | undefined,
  newsOverlay: number
): string {
  const seriesFingerprints = Array.from(pointsMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([seriesId, pts]) => {
      const last = pts.at(-1);
      return `${seriesId}:${pts.length}:${last?.observedAt ?? ""}:${last?.value ?? ""}`;
    });

  const payload = JSON.stringify({
    series: seriesFingerprints,
    weights,
    manualPe: manualValuation?.forwardPe ?? null,
    manualAsOf: manualValuation?.forwardPeAsOf ?? null,
    newsOverlay: Math.round(newsOverlay * 1000) / 1000,
  });

  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

function runAndPersistSanityRules(
  res: CompositeRiskResult,
  db: BetterSQLite3Database<typeof schema>
): number | null {
  let calibration: CalibrationReport | null = null;
  let nearTerm: NearTermScenarioReport | null = null;

  try {
    const calRow = db
      .select()
      .from(schema.calibrationCache)
      .where(eq(schema.calibrationCache.id, "core_v1"))
      .get();
    if (calRow) {
      const parsed = JSON.parse(calRow.payloadJson) as { calibration?: CalibrationReport };
      calibration = parsed.calibration ?? null;
    }

    const scenRow = db
      .select()
      .from(schema.scenarioSnapshots)
      .orderBy(desc(schema.scenarioSnapshots.asOfDate))
      .limit(1)
      .get();
    if (scenRow) {
      const parsed = JSON.parse(scenRow.payloadJson) as { nearTerm?: NearTermScenarioReport };
      nearTerm = parsed.nearTerm ?? null;
    }

    const coreScore = calibration?.currentCoreScore ?? null;
    const report = evaluateModelSanityRules({
      riskResult: res,
      coreScore,
      calibration,
      nearTerm,
    });
    saveSanityAuditReport(report, db);
    return coreScore;
  } catch {
    return calibration?.currentCoreScore ?? null;
  }
}

function upsertSnapshotRow(
  res: CompositeRiskResult,
  db: BetterSQLite3Database<typeof schema>,
  metadata?: { dataSnapshotHash?: string; codeVersion?: string }
): void {
  const hash = metadata?.dataSnapshotHash ?? null;
  const codeVersion = metadata?.codeVersion ?? getAppCodeVersion();
  db.insert(schema.snapshots)
    .values({
      asOfDate: res.asOfDate,
      capturedAtUtc: res.capturedAtUtc,
      quantScore: res.quantScore,
      newsOverlay: res.newsOverlay,
      compositeScore: res.compositeScore,
      band: res.band.name,
      confluenceAdj: res.confluenceAdj,
      reliefAdj: res.reliefAdj,
      categoryScoresJson: JSON.stringify(res.categories),
      indicatorDetailsJson: JSON.stringify(res.indicators),
      weightsJson: JSON.stringify(res.weightsUsed),
      dataSnapshotHash: hash,
      codeVersion,
    })
    .onConflictDoUpdate({
      target: schema.snapshots.asOfDate,
      set: {
        capturedAtUtc: res.capturedAtUtc,
        quantScore: res.quantScore,
        newsOverlay: res.newsOverlay,
        compositeScore: res.compositeScore,
        band: res.band.name,
        confluenceAdj: res.confluenceAdj,
        reliefAdj: res.reliefAdj,
        categoryScoresJson: JSON.stringify(res.categories),
        indicatorDetailsJson: JSON.stringify(res.indicators),
        weightsJson: JSON.stringify(res.weightsUsed),
        dataSnapshotHash: hash,
        codeVersion,
      },
    })
    .run();
}

export function computeAndSaveRiskSnapshot(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  asOfDate?: string;
}): CompositeRiskResult {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap = loadAllSeriesPointsMap(sqlite);
  const manualValuation = getManualValuationInputs(db);
  const weights = getCategoryWeights(db);
  const asOfDate = options?.asOfDate ?? new Date().toISOString().slice(0, 10);
  const newsState = getActiveNewsOverlayForRisk({ db });
  const quantPromoSettings = getQuantPromotionSettings(db);
  const quantEval = quantPromoSettings.allowValidatedQuantSignals
    ? evaluateQuantPromotion({
        runsMap: loadLatestQuantRunsMap(db),
        allowValidatedQuantSignals: true,
      })
    : null;

  const result = computeCompositeRiskFromSeriesMap(pointsMap, {
    weights,
    manualValuation,
    asOfDate,
    newsOverlay: newsState.cappedOverlayPts,
    categoryNewsAdjustments: newsState.categoryAdjustments,
    quantSignalAdj: quantEval?.appliedAdjPts ?? 0,
  });

  const dataSnapshotHash = computeDataSnapshotHash(
    pointsMap,
    weights,
    manualValuation,
    newsState.cappedOverlayPts
  );
  const codeVersion = getAppCodeVersion();
  upsertSnapshotRow(result, db, { dataSnapshotHash, codeVersion });
  runAndPersistSanityRules(result, db);
  return result;
}

function extractRecentTradingDates(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  daysBack: number
): string[] {
  const spx = pointsMap.get("yahoo:^GSPC") ?? pointsMap.get("cboe:VIX") ?? [];
  if (spx.length === 0) return [];
  const latestMs = Date.parse(spx.at(-1)!.observedAt);
  const cutoffIso = new Date(latestMs - daysBack * 86_400_000).toISOString().slice(0, 10);
  const dates = Array.from(
    new Set(spx.map((p) => p.observedAt.slice(0, 10)).filter((d) => d >= cutoffIso))
  ).sort((a, b) => a.localeCompare(b));
  return dates;
}

export function backfillRiskSnapshotsFromHistory(options?: {
  daysBack?: number;
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): number {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap = loadAllSeriesPointsMap(sqlite);
  const manualValuation = getManualValuationInputs(db);
  const weights = getCategoryWeights(db);
  const dates = extractRecentTradingDates(pointsMap, options?.daysBack ?? 40);

  let count = 0;
  for (const d of dates) {
    const res = computeCompositeRiskFromSeriesMap(pointsMap, {
      weights,
      manualValuation,
      asOfDate: d,
      nowMs: Date.parse(`${d}T23:59:59.000Z`),
    });
    upsertSnapshotRow(res, db);
    count += 1;
  }

  // Ensure current today row reflects latest timestamp too
  const today = new Date().toISOString().slice(0, 10);
  if (!dates.includes(today)) {
    computeAndSaveRiskSnapshot({ db, sqlite, asOfDate: today });
    count += 1;
  }

  return count;
}

function diffCategories(
  current: CompositeRiskResult,
  previous: CompositeRiskResult | null
): CategoryContributionDelta[] {
  const prevCatMap = new Map<string, ScoredCategoryDetail>(
    (previous?.categories ?? []).map((c) => [c.id, c])
  );
  const items: CategoryContributionDelta[] = current.categories.map((c) => {
    const prev = prevCatMap.get(c.id);
    const previousPts = prev?.weightedContributionPts ?? c.weightedContributionPts;
    return {
      categoryId: c.id,
      label: c.label,
      currentPts: Math.round(c.weightedContributionPts * 1000) / 1000,
      previousPts: Math.round(previousPts * 1000) / 1000,
      deltaPts: Math.round((c.weightedContributionPts - previousPts) * 1000) / 1000,
    };
  });

  // Also capture net confluence/relief shift if it changed between snapshots
  const curAdj = current.confluenceAdj + current.reliefAdj;
  const prevAdj = previous ? previous.confluenceAdj + previous.reliefAdj : curAdj;
  if (Math.abs(curAdj - prevAdj) > 0.001 || curAdj !== 0) {
    items.push({
      categoryId: "adjustments",
      label: "Confluence / Relief Adj.",
      currentPts: curAdj,
      previousPts: prevAdj,
      deltaPts: Math.round((curAdj - prevAdj) * 1000) / 1000,
    });
  }

  return items.sort((a, b) => Math.abs(b.deltaPts) - Math.abs(a.deltaPts));
}

function diffIndicators(
  current: CompositeRiskResult,
  previous: CompositeRiskResult | null
): IndicatorContributionDelta[] {
  if (!previous) return [];
  const prevMap = new Map<string, ScoredIndicatorDetail>(previous.indicators.map((i) => [i.id, i]));

  return current.indicators
    .map((cur) => {
      const prev = prevMap.get(cur.id);
      const prevPts = prev?.contributionPts ?? cur.contributionPts;
      return {
        id: cur.id,
        label: cur.label,
        category: cur.category,
        currentPts: cur.contributionPts,
        previousPts: prevPts,
        deltaPts: Math.round((cur.contributionPts - prevPts) * 10_000) / 10_000,
        currentValue: cur.value,
        previousValue: prev?.value ?? null,
        unit: cur.unit,
      };
    })
    .filter((d) => Math.abs(d.deltaPts) >= 0.001)
    .sort((a, b) => Math.abs(b.deltaPts) - Math.abs(a.deltaPts))
    .slice(0, 10);
}

function findDateAtOffset(datesAsc: string[], latestDate: string, daysBack: number): string | null {
  if (datesAsc.length < 2) return null;
  if (daysBack <= 1) {
    for (let i = datesAsc.length - 1; i >= 0; i -= 1) {
      if (datesAsc[i]! < latestDate) return datesAsc[i]!;
    }
    return null;
  }
  const targetIso = new Date(Date.parse(`${latestDate}T00:00:00Z`) - daysBack * 86_400_000)
    .toISOString()
    .slice(0, 10);
  let candidate: string | null = null;
  for (let i = datesAsc.length - 1; i >= 0; i -= 1) {
    if (datesAsc[i]! <= targetIso) {
      candidate = datesAsc[i]!;
      break;
    }
  }
  return candidate ?? (datesAsc[0]! < latestDate ? datesAsc[0]! : null);
}

export function getRiskDashboardPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): RiskDashboardPayload {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const appMode = getAppMode();
  const weights = getCategoryWeights(db);
  const manualValuation = getManualValuationInputs(db);

  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap(sqlite);

  const latestDataDate =
    extractRecentTradingDates(pointsMap, 365).at(-1) ?? new Date().toISOString().slice(0, 10);
  const currentAsOfDate =
    appMode.mode === "DEMO" ? latestDataDate : new Date().toISOString().slice(0, 10);
  const newsState =
    appMode.mode === "DEMO" ? getActiveNewsOverlayForRisk() : getActiveNewsOverlayForRisk({ db });
  const quantSignalAdj =
    appMode.mode === "DEMO"
      ? 0
      : (() => {
          const settings = getQuantPromotionSettings(db);
          if (!settings.allowValidatedQuantSignals) return 0;
          return evaluateQuantPromotion({
            runsMap: loadLatestQuantRunsMap(db),
            allowValidatedQuantSignals: true,
          }).appliedAdjPts;
        })();

  const current = computeCompositeRiskFromSeriesMap(pointsMap, {
    weights,
    manualValuation,
    asOfDate: currentAsOfDate,
    nowMs: appMode.mode === "DEMO" ? Date.parse(`${latestDataDate}T23:59:59.000Z`) : Date.now(),
    newsOverlay: newsState.cappedOverlayPts,
    categoryNewsAdjustments: newsState.categoryAdjustments,
    quantSignalAdj,
  });

  const dataSnapshotHash = computeDataSnapshotHash(
    pointsMap,
    weights,
    manualValuation,
    newsState.cappedOverlayPts
  );
  const codeVersion = getAppCodeVersion();
  let coreScore: number | null = null;

  // In LIVE mode, persist current snapshot and check stored snapshot history
  let history: RiskSnapshotHistoryPoint[] = [];
  if (appMode.mode === "LIVE") {
    upsertSnapshotRow(current, db, { dataSnapshotHash, codeVersion });
    coreScore = runAndPersistSanityRules(current, db);
    const rows = db
      .select()
      .from(schema.snapshots)
      .orderBy(desc(schema.snapshots.asOfDate))
      .limit(45)
      .all();

    if (rows.length < 3) {
      backfillRiskSnapshotsFromHistory({ daysBack: 35, db, sqlite });
    }

    const refreshedRows = db
      .select()
      .from(schema.snapshots)
      .orderBy(desc(schema.snapshots.asOfDate))
      .limit(45)
      .all()
      .reverse();

    history = refreshedRows.map((r) => ({
      date: r.asOfDate,
      compositeScore: r.compositeScore,
      quantScore: r.quantScore,
      band: r.band,
    }));
  }

  // Compute deterministic 1D / 1W / 1M baselines using active weights so waterfall & deltas
  // reflect true market/macro moves rather than weight-preset edits.
  const tradingDates = extractRecentTradingDates(pointsMap, 60);
  const refDate1d = findDateAtOffset(tradingDates, latestDataDate, 1);
  const refDate1w = findDateAtOffset(tradingDates, latestDataDate, 7);
  const refDate1m = findDateAtOffset(tradingDates, latestDataDate, 30);

  const scoreAtDate = (d: string | null): CompositeRiskResult | null => {
    if (!d) return null;
    return computeCompositeRiskFromSeriesMap(pointsMap, {
      weights,
      manualValuation,
      asOfDate: d,
      nowMs: Date.parse(`${d}T23:59:59.000Z`),
    });
  };

  const prev1d = scoreAtDate(refDate1d);
  const prev1w = scoreAtDate(refDate1w);
  const prev1m = scoreAtDate(refDate1m);

  if (appMode.mode === "DEMO") {
    const recentDemoDates = tradingDates.slice(-30);
    history = recentDemoDates.map((d) => {
      const s = computeCompositeRiskFromSeriesMap(pointsMap, {
        weights,
        manualValuation,
        asOfDate: d,
        nowMs: Date.parse(`${d}T23:59:59.000Z`),
      });
      return {
        date: d,
        compositeScore: s.compositeScore,
        quantScore: s.quantScore,
        band: s.band.name,
      };
    });
  }

  const delta = (prev: CompositeRiskResult | null) =>
    prev ? Math.round((current.compositeScore - prev.compositeScore) * 100) / 100 : null;

  return {
    mode: appMode.mode,
    current,
    coreScore,
    dataSnapshotHash,
    codeVersion,
    deltas: {
      change1d: delta(prev1d),
      change1w: delta(prev1w),
      change1m: delta(prev1m),
      prev1dDate: refDate1d,
      prev1wDate: refDate1w,
      prev1mDate: refDate1m,
    },
    waterfall1d: diffCategories(current, prev1d),
    waterfall1w: diffCategories(current, prev1w),
    topMovers1d: diffIndicators(current, prev1d),
    topMovers1w: diffIndicators(current, prev1w),
    history,
  };
}

/**
 * Attach Phase 2 percentile, contribution points, and threshold metadata onto matching indicator tiles.
 */
export function attachRiskToIndicatorTiles(
  tiles: IndicatorTileView[],
  currentRisk: CompositeRiskResult
): IndicatorTileView[] {
  const levelMatchIds = new Set<string>([
    "hy_oas_level",
    "ccc_oas_level",
    "ig_oas_level",
    "baa10y_level",
    "hy_ig_gap",
    "sloos_tightening",
    "stlfsi4",
    "nfci",
    "cape_nowcast",
    "forward_pe",
    "equity_risk_premium",
    "spy_top10_weight",
    "us_10y_level",
    "us_2y_level",
    "curve_10y_2y",
    "curve_10y_3m",
    "real_10y_yield",
    "term_premium_10y",
    "breakeven_10y",
    "move_index",
    "vix_level",
    "vvix_level",
    "skew_level",
    "put_call_ratio",
    "unrate_level",
    "sahm_rule",
    "claims_4wk",
    "cpi_yoy",
    "core_pce_yoy",
    "umcsent",
    "cfnai",
    "sectors_above_200d",
    "brent_level",
  ]);

  const bySeries = new Map<string, ScoredIndicatorDetail>();
  for (const ind of currentRisk.indicators) {
    if (!ind.isAvailable || !levelMatchIds.has(ind.id)) continue;
    bySeries.set(ind.usedSeriesId, ind);
    if (ind.id === "forward_pe") {
      bySeries.set("yahoo:SPY_TRAILING_PE", ind);
    }
  }

  // Also map derived SMA distance tiles cleanly to their corresponding indicator scores
  const spxVs200 = currentRisk.indicators.find((i) => i.id === "spx_vs_200d" && i.isAvailable);
  const qqqVs200 = currentRisk.indicators.find((i) => i.id === "qqq_vs_200d" && i.isAvailable);
  if (spxVs200) bySeries.set("derived:SPX_VS_200D", spxVs200);
  if (qqqVs200) bySeries.set("derived:QQQ_VS_200D", qqqVs200);

  return tiles.map((tile) => {
    const matched = bySeries.get(tile.seriesId);
    if (!matched) return tile;
    return {
      ...tile,
      risk: {
        percentilePct:
          matched.percentileRisk !== null ? Math.round(matched.percentileRisk * 100) : null,
        contributionPts: matched.contributionPts,
        rawRisk01: matched.rawRisk01,
        warning: matched.warning,
        danger: matched.danger,
        direction: matched.direction,
      },
    };
  });
}
