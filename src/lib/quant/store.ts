import type Database from "better-sqlite3";
import { desc } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { QUANT_MODEL_DEFINITIONS, QUANT_MODEL_MAP } from "@/config/quant-models";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { checkQuantServiceHealth, runQuantModelRemote } from "@/lib/quant/client";
import {
  evaluateQuantPromotion,
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
} from "@/lib/quant/promotion";
import {
  ModelRunResponseSchema,
  type QuantConsensusSummary,
  type QuantModelCardView,
  type QuantModelRunResult,
  type QuantServiceHealth,
} from "@/lib/quant/types";
import { buildExpandingCoreHistory } from "@/lib/risk/calibration-bridge";
import { getHistoryEpisodesPayload } from "@/lib/risk/history-cache";
import { summarizeQuantLabPage } from "@/lib/summary/page-summaries";

export const QUANT_SERIES_KEYS = [
  "yahoo:^GSPC",
  "yahoo:SPY",
  "yahoo:QQQ",
  "yahoo:RSP",
  "fred:VIXCLS",
  "cboe:VIX",
  "yahoo:^VIX",
  "fred:BAA10Y",
  "fred:T10Y2Y",
  "yahoo:XLK",
  "yahoo:XLF",
  "yahoo:XLE",
  "yahoo:XLV",
  "yahoo:XLY",
  "yahoo:XLP",
  "yahoo:XLI",
  "yahoo:XLB",
  "yahoo:XLU",
  "yahoo:XLRE",
  "yahoo:XLC",
] as const;

export interface QuantCrashBand {
  id: string;
  label: string;
  peakDate: string;
  troughDate: string;
  depthPct: number;
}

export interface QuantOverviewPayload {
  mode: "DEMO" | "LIVE";
  serviceOnline: boolean;
  serviceError?: string;
  serviceHealth: QuantServiceHealth | null;
  consensus: QuantConsensusSummary;
  cards: QuantModelCardView[];
  todaySummary: string;
  nextScheduledRunHkt: string;
}

export interface QuantModelDetailPayload {
  mode: "DEMO" | "LIVE";
  definition: (typeof QUANT_MODEL_DEFINITIONS)[number];
  serviceOnline: boolean;
  serviceError?: string;
  serviceHealth: QuantServiceHealth | null;
  availableInService: boolean;
  latestRun: QuantModelRunResult | null;
  recentRuns: Array<{
    computedAtUtc: string;
    asOfDate: string;
    status: string;
    evidenceLabel: string;
    durationMs: number;
    params: Record<string, unknown>;
  }>;
  crashBands: QuantCrashBand[];
  nextScheduledRunHkt: string;
}

export function getNextScheduledQuantRunHkt(): string {
  // Heavy quant fits run automatically on weekdays at 06:25 HKT (after US close & valuation ingestion)
  return "Daily 06:25 HKT";
}

function buildQuantSeriesPayload(mode: "DEMO" | "LIVE"): {
  series: Record<string, Array<{ date: string; value: number }>>;
  coreHistory: Array<{ date: string; value: number }>;
  portfolioHoldings: Array<{ ticker: string; market_value_usd: number; beta: number }>;
} {
  const pointsMap = mode === "DEMO" ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap();

  // In DEMO mode ONLY, extend SPY / RSP / 11 sector ETFs along demo SPX history when short (< 600 pts)
  // so multi-year Absorption Ratio, Kalman QQQ/SPY Beta, and OU 20Y windows execute on bundled fixtures.
  if (mode === "DEMO") {
    const spx = pointsMap.get("yahoo:^GSPC") ?? [];
    if (spx.length >= 600) {
      const extendDemoProxy = (
        key: string,
        scaleFactor: number,
        phaseOffset: number,
        driftTilt = 0
      ) => {
        const cur = pointsMap.get(key) ?? [];
        if (cur.length >= spx.length - 5) return;
        const pts = spx.map((pt, idx) => {
          const factor =
            1 + driftTilt * (idx / spx.length) + 0.03 * Math.sin(idx * 0.09 + phaseOffset);
          return {
            observedAt: pt.observedAt,
            value: Math.max(1, Math.round(pt.value * scaleFactor * factor * 100) / 100),
          };
        });
        pointsMap.set(key, pts);
      };

      extendDemoProxy("yahoo:SPY", 0.1, 0.2, 0);
      extendDemoProxy("yahoo:RSP", 0.031, 1.4, -0.06);
      const sectorTickers = [
        "yahoo:XLK",
        "yahoo:XLF",
        "yahoo:XLE",
        "yahoo:XLV",
        "yahoo:XLY",
        "yahoo:XLP",
        "yahoo:XLI",
        "yahoo:XLB",
        "yahoo:XLU",
        "yahoo:XLRE",
        "yahoo:XLC",
      ];
      sectorTickers.forEach((sym, i) => {
        extendDemoProxy(sym, 0.02 + 0.002 * i, 0.55 * (i + 1), i % 3 === 0 ? 0.08 : -0.04);
      });
    }
  }

  const series: Record<string, Array<{ date: string; value: number }>> = {};
  for (const key of QUANT_SERIES_KEYS) {
    const pts = pointsMap.get(key) ?? [];
    if (pts.length > 0) {
      series[key] = pts.map((p) => ({
        date: p.observedAt.slice(0, 10),
        value: p.value,
      }));
    }
  }

  const coreEval = buildExpandingCoreHistory(pointsMap, { stepTradingDays: 5 });
  const coreHistory = coreEval.map((row) => ({
    date: row.date,
    value: row.coreScore,
  }));

  const db = getDb();
  const rawHoldings = db.select().from(schema.holdings).all();
  const fundamentals = db.select().from(schema.equityFundamentals).all();
  const fundMap = new Map(fundamentals.map((f) => [f.ticker.toUpperCase(), f]));

  const portfolioHoldings = rawHoldings.map((h) => {
    const f = fundMap.get(h.ticker.toUpperCase());
    const px = f?.price ?? h.costBasis;
    return {
      ticker: h.ticker.toUpperCase(),
      market_value_usd: Math.max(0, Math.round(h.shares * px * 100) / 100),
      beta: f?.beta ?? 1.0,
    };
  });

  return { series, coreHistory, portfolioHoldings };
}

export function saveQuantModelRun(
  run: QuantModelRunResult,
  db: BetterSQLite3Database<typeof schema> = getDb(),
  sqlite: Database.Database = getSqlite()
): void {
  const validated = ModelRunResponseSchema.parse(run);
  db.insert(schema.quantModelRuns)
    .values({
      modelId: validated.model_id,
      asOfDate: validated.as_of_date,
      computedAtUtc: validated.computed_at_utc,
      status: validated.status,
      evidenceLabel: validated.evidence.label,
      primaryValue: validated.primary_metric_value ?? null,
      primaryUnit: validated.primary_metric_unit,
      paramsJson: JSON.stringify(validated.reproducibility.params),
      resultJson: JSON.stringify(validated),
      reproducibilityJson: JSON.stringify(validated.reproducibility),
      durationMs: validated.reproducibility.execution_ms,
    })
    .run();

  // Keep latest 10 runs per model so local SQLite stays lean
  sqlite
    .prepare(
      `DELETE FROM quant_model_runs
       WHERE model_id = ?
         AND id NOT IN (
           SELECT id FROM quant_model_runs WHERE model_id = ? ORDER BY computed_at_utc DESC, id DESC LIMIT 10
         )`
    )
    .run(validated.model_id, validated.model_id);
}

export function loadLatestQuantRuns(
  db: BetterSQLite3Database<typeof schema> = getDb()
): Map<string, QuantModelRunResult> {
  return loadLatestQuantRunsMap(db);
}

export function computeQuantConsensus(
  runsMap: Map<string, QuantModelRunResult>,
  options?: { allowValidatedQuantSignals?: boolean; db?: BetterSQLite3Database<typeof schema> }
): QuantConsensusSummary {
  const totalModels = QUANT_MODEL_DEFINITIONS.length;
  let evaluatedCount = 0;
  let stressCount = 0;
  let watchCount = 0;
  let normalCount = 0;
  let infoCount = 0;
  let insufficientCount = 0;
  let strongEvidenceCount = 0;
  let moderateEvidenceCount = 0;

  for (const def of QUANT_MODEL_DEFINITIONS) {
    const run = runsMap.get(def.id);
    if (!run) continue;
    evaluatedCount += 1;
    if (run.status === "Stress") stressCount += 1;
    else if (run.status === "Watch") watchCount += 1;
    else if (run.status === "Normal") normalCount += 1;
    else if (run.status === "Informational") infoCount += 1;
    else insufficientCount += 1;

    if (run.evidence.label === "Strong") strongEvidenceCount += 1;
    else if (run.evidence.label === "Moderate") moderateEvidenceCount += 1;
  }

  let allowSwitch = options?.allowValidatedQuantSignals;
  if (allowSwitch === undefined) {
    try {
      allowSwitch = getQuantPromotionSettings(options?.db).allowValidatedQuantSignals;
    } catch {
      allowSwitch = false;
    }
  }

  const evalRes = evaluateQuantPromotion({
    runsMap,
    allowValidatedQuantSignals: Boolean(allowSwitch),
  });

  // SPEC 2.22 promotion rules: headline composite score NEVER changes unless (a)-(c) pass AND (d) is toggled ON.
  const promotionEligible = evalRes.eligibleModelIds.length > 0;
  const promotionNote =
    evalRes.activePromotedModelIds.length > 0
      ? `${evalRes.activePromotedModelIds.length} validated model(s) promoted (${evalRes.appliedAdjPts >= 0 ? "+" : ""}${evalRes.appliedAdjPts.toFixed(2)} pts applied, cap ±0.50).`
      : promotionEligible
        ? `${evalRes.eligibleModelIds.length} model(s) satisfy all 3 validation gates. Isolated until "Allow validated quant signals" is enabled in Settings.`
        : `Experimental research layer only: ${evalRes.eligibleModelIds.length} of ${totalModels} model(s) satisfy all 3 promotion gates. Does not alter headline Crash Risk score.`;

  const headlineText =
    evaluatedCount === 0
      ? "No cached Quant Lab model runs yet. Start the Python quant service and run all 10 models."
      : `${stressCount} of ${totalModels} models say Stress (${watchCount} Watch, ${normalCount} Normal, ${infoCount} Informational${insufficientCount > 0 ? `, ${insufficientCount} Insufficient data` : ""}).`;

  return {
    totalModels,
    evaluatedCount,
    stressCount,
    watchCount,
    normalCount,
    infoCount,
    insufficientCount,
    strongEvidenceCount,
    moderateEvidenceCount,
    experimentalScore10: evalRes.experimentalScore10,
    promotedModelIds: evalRes.activePromotedModelIds,
    promotionToggleEnabled: Boolean(allowSwitch),
    promotionAppliedPts: evalRes.appliedAdjPts,
    promotionEligible,
    promotionNote,
    headlineText,
  };
}

export async function loadQuantOverviewPayload(): Promise<QuantOverviewPayload> {
  const appMode = getAppMode();
  const runsMap = loadLatestQuantRuns();
  const healthProbe = await checkQuantServiceHealth();
  const availableSet = new Set(healthProbe.health?.models_available ?? []);
  const consensus = computeQuantConsensus(runsMap);
  const nextScheduledRunHkt = getNextScheduledQuantRunHkt();

  const cards: QuantModelCardView[] = QUANT_MODEL_DEFINITIONS.map((def) => ({
    modelId: def.id,
    order: def.order,
    name: def.name,
    shortTag: def.shortTag,
    plainSummary: def.plainSummary,
    cachedRun: runsMap.get(def.id) ?? null,
    availableInService: healthProbe.online ? availableSet.has(def.id) : false,
    nextScheduledRunHkt,
  }));

  return {
    mode: appMode.mode,
    serviceOnline: healthProbe.online,
    serviceError: healthProbe.error,
    serviceHealth: healthProbe.health,
    consensus,
    cards,
    todaySummary: summarizeQuantLabPage(consensus, healthProbe.online),
    nextScheduledRunHkt,
  };
}

export async function loadQuantModelDetailPayload(
  modelId: string
): Promise<QuantModelDetailPayload | null> {
  const definition = QUANT_MODEL_MAP.get(modelId);
  if (!definition) return null;

  const appMode = getAppMode();
  const db = getDb();
  const rows = db
    .select()
    .from(schema.quantModelRuns)
    .orderBy(desc(schema.quantModelRuns.computedAtUtc), desc(schema.quantModelRuns.id))
    .all()
    .filter((r) => r.modelId === modelId);

  let latestRun: QuantModelRunResult | null = null;
  const recentRuns: QuantModelDetailPayload["recentRuns"] = [];

  for (const row of rows) {
    if (!latestRun) {
      const parsed = ModelRunResponseSchema.safeParse(JSON.parse(row.resultJson));
      if (parsed.success) latestRun = parsed.data;
    }
    let parsedParams: Record<string, unknown> = {};
    try {
      parsedParams = JSON.parse(row.paramsJson) as Record<string, unknown>;
    } catch {
      parsedParams = {};
    }
    recentRuns.push({
      computedAtUtc: row.computedAtUtc,
      asOfDate: row.asOfDate,
      status: row.status,
      evidenceLabel: row.evidenceLabel,
      durationMs: row.durationMs,
      params: parsedParams,
    });
  }

  const healthProbe = await checkQuantServiceHealth();
  const availableSet = new Set(healthProbe.health?.models_available ?? []);

  // Load 1985+ crash intervals so charts shade historic crises gently in soft red
  let crashBands: QuantCrashBand[] = [];
  try {
    const hist = getHistoryEpisodesPayload();
    crashBands = hist.episodes
      .filter((ep) => ep.peakDate >= "1985-01-01")
      .map((ep) => ({
        id: ep.id,
        label: ep.label,
        peakDate: ep.peakDate,
        troughDate: ep.troughDate,
        depthPct: ep.depthPct,
      }));
  } catch {
    crashBands = [];
  }

  return {
    mode: appMode.mode,
    definition,
    serviceOnline: healthProbe.online,
    serviceError: healthProbe.error,
    serviceHealth: healthProbe.health,
    availableInService: healthProbe.online ? availableSet.has(definition.id) : false,
    latestRun,
    recentRuns,
    crashBands,
    nextScheduledRunHkt: getNextScheduledQuantRunHkt(),
  };
}

export async function runAndCacheQuantModel(
  modelId: string,
  params?: Record<string, number | string | boolean>,
  options?: { seed?: number; baseUrl?: string }
): Promise<QuantModelRunResult> {
  const def = QUANT_MODEL_MAP.get(modelId);
  if (!def) {
    throw new Error(`Unknown Quant Lab model '${modelId}'.`);
  }

  const appMode = getAppMode();
  const { series, coreHistory, portfolioHoldings } = buildQuantSeriesPayload(appMode.mode);
  const mergedParams: Record<string, number | string | boolean> = {
    ...def.defaultParams,
    ...(params ?? {}),
  };

  const result = await runQuantModelRemote(
    {
      model_id: modelId,
      series,
      core_history: coreHistory,
      params: mergedParams,
      portfolio_holdings: portfolioHoldings,
      seed: options?.seed ?? 42,
    },
    { baseUrl: options?.baseUrl, timeoutMs: 35_000 }
  );

  saveQuantModelRun(result);
  return result;
}

export async function refreshAllQuantModelsBatch(options?: {
  modelIds?: string[];
  baseUrl?: string;
}): Promise<{ savedCount: number; errors: Record<string, string>; offline: boolean }> {
  const healthProbe = await checkQuantServiceHealth(options?.baseUrl);
  if (!healthProbe.online || !healthProbe.health) {
    return {
      savedCount: 0,
      errors: { service: healthProbe.error ?? "Quant service offline" },
      offline: true,
    };
  }

  const available = new Set(healthProbe.health.models_available);
  const targetIds = (options?.modelIds ?? QUANT_MODEL_DEFINITIONS.map((m) => m.id)).filter((id) =>
    available.has(id)
  );
  if (targetIds.length === 0) {
    return { savedCount: 0, errors: {}, offline: false };
  }

  const appMode = getAppMode();
  const { series, coreHistory, portfolioHoldings } = buildQuantSeriesPayload(appMode.mode);

  let savedCount = 0;
  const errors: Record<string, string> = {};

  for (const id of targetIds) {
    const def = QUANT_MODEL_MAP.get(id);
    if (!def) continue;
    try {
      const run = await runQuantModelRemote(
        {
          model_id: id,
          series,
          core_history: coreHistory,
          params: { ...def.defaultParams },
          portfolio_holdings: portfolioHoldings,
          seed: 42,
        },
        { baseUrl: options?.baseUrl, timeoutMs: 60_000 }
      );
      saveQuantModelRun(run);
      savedCount += 1;
    } catch (err) {
      errors[id] = err instanceof Error ? err.message : "Failed to compute model";
    }
  }

  return {
    savedCount,
    errors,
    offline: false,
  };
}
