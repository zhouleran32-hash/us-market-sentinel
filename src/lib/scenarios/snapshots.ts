import type Database from "better-sqlite3";
import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { DEFAULT_MEDIUM_TERM_WEIGHTS } from "@/config/scenarios";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { type AnalogReport } from "@/lib/risk/analogs";
import { type CalibrationReport } from "@/lib/risk/calibration";
import {
  buildCausalCoreFeatures,
  evaluateCoreAtDate,
  type SeriesPointLite,
} from "@/lib/risk/core-model";
import { getPhase3CachedBundle, type Phase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { buildFanAndMonteCarlo } from "@/lib/scenarios/fan-and-montecarlo";
import { buildFarFutureScenarios } from "@/lib/scenarios/far-future";
import { buildMediumTermScenarios, mergeMediumTermWeights } from "@/lib/scenarios/medium-term";
import { buildNearTermScenarios } from "@/lib/scenarios/near-term";
import type {
  MediumTermWeightMap,
  Phase4ScenariosBundle,
  ScenarioHistoryPoint,
} from "@/lib/scenarios/types";

const SCENARIO_CACHE_ID = "scenarios_v1";
const SETTINGS_MED_WEIGHTS_KEY = "scenarios:medium_weights_v1";
const SETTINGS_STRUCTURAL_NOTES_KEY = "scenarios:structural_notes_v1";

let cachedDemoPhase4: Phase4ScenariosBundle | null = null;
let demoWeights: MediumTermWeightMap = mergeMediumTermWeights(DEFAULT_MEDIUM_TERM_WEIGHTS);
let demoStructuralNotes: Record<string, string> = {};
let demoHistoryCache: ScenarioHistoryPoint[] | null = null;

function readSettingJson<T>(
  key: string,
  fallback: T,
  db?: BetterSQLite3Database<typeof schema>
): T {
  if (getAppMode().mode === "DEMO" && !db) return fallback;
  const conn = db ?? getDb();
  const row = conn.select().from(schema.settings).where(eq(schema.settings.key, key)).get();
  if (!row) return fallback;
  try {
    return JSON.parse(row.valueJson) as T;
  } catch {
    return fallback;
  }
}

function writeSettingJson(
  key: string,
  value: unknown,
  db?: BetterSQLite3Database<typeof schema>
): void {
  const conn = db ?? getDb();
  const now = new Date().toISOString();
  const payload = JSON.stringify(value);
  conn
    .insert(schema.settings)
    .values({ key, valueJson: payload, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: payload, updatedAt: now },
    })
    .run();
}

export function getScenarioCustomizationSettings(options?: {
  db?: BetterSQLite3Database<typeof schema>;
}): {
  mediumWeights: MediumTermWeightMap;
  structuralNotes: Record<string, string>;
} {
  if (getAppMode().mode === "DEMO" && !options?.db) {
    return { mediumWeights: demoWeights, structuralNotes: demoStructuralNotes };
  }
  const medRaw = readSettingJson<Partial<MediumTermWeightMap> | null>(
    SETTINGS_MED_WEIGHTS_KEY,
    null,
    options?.db
  );
  const notes = readSettingJson<Record<string, string>>(
    SETTINGS_STRUCTURAL_NOTES_KEY,
    {},
    options?.db
  );
  return {
    mediumWeights: mergeMediumTermWeights(medRaw),
    structuralNotes: notes,
  };
}

export function saveScenarioCustomizationSettings(
  update: {
    mediumWeights?: Partial<MediumTermWeightMap>;
    structuralNotes?: Record<string, string>;
  },
  options?: { db?: BetterSQLite3Database<typeof schema> }
): {
  mediumWeights: MediumTermWeightMap;
  structuralNotes: Record<string, string>;
} {
  const current = getScenarioCustomizationSettings(options);
  const nextWeights = update.mediumWeights
    ? mergeMediumTermWeights({
        soft_landing: {
          ...current.mediumWeights.soft_landing,
          ...(update.mediumWeights.soft_landing ?? {}),
        },
        rate_shock: {
          ...current.mediumWeights.rate_shock,
          ...(update.mediumWeights.rate_shock ?? {}),
        },
        sector_credit_unwind: {
          ...current.mediumWeights.sector_credit_unwind,
          ...(update.mediumWeights.sector_credit_unwind ?? {}),
        },
        stagflation_grind: {
          ...current.mediumWeights.stagflation_grind,
          ...(update.mediumWeights.stagflation_grind ?? {}),
        },
        policy_pivot_rally: {
          ...current.mediumWeights.policy_pivot_rally,
          ...(update.mediumWeights.policy_pivot_rally ?? {}),
        },
      })
    : current.mediumWeights;

  const nextNotes = update.structuralNotes
    ? { ...current.structuralNotes, ...update.structuralNotes }
    : current.structuralNotes;

  if (getAppMode().mode === "DEMO" && !options?.db) {
    demoWeights = nextWeights;
    demoStructuralNotes = nextNotes;
    cachedDemoPhase4 = null;
    return { mediumWeights: demoWeights, structuralNotes: demoStructuralNotes };
  }

  writeSettingJson(SETTINGS_MED_WEIGHTS_KEY, nextWeights, options?.db);
  writeSettingJson(SETTINGS_STRUCTURAL_NOTES_KEY, nextNotes, options?.db);
  return { mediumWeights: nextWeights, structuralNotes: nextNotes };
}

/**
 * Pure computation of the full Phase 4 Scenario Engine payload (Near Term, Medium Term,
 * Far Future 1871+, Analog & 10,000-path Two-Regime Monte Carlo Fan Charts, Key Levels).
 */
export function computePhase4Bundle(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  phase3Bundle: Phase3CachedBundle;
  mediumWeights?: Partial<MediumTermWeightMap> | null;
  structuralNotes?: Record<string, string>;
  asOfDate?: string;
  mcPaths?: number;
  newsOverlay?: number;
  newsTiltLogit?: number;
}): Phase4ScenariosBundle {
  const {
    pointsMap,
    phase3Bundle,
    mediumWeights,
    structuralNotes,
    asOfDate,
    mcPaths = 10_000,
    newsOverlay = 0,
    newsTiltLogit = 0,
  } = params;

  const evalDate = asOfDate ?? phase3Bundle.asOfDate;
  const riskResult = computeCompositeRiskFromSeriesMap(pointsMap, {
    asOfDate: evalDate,
    newsOverlay,
  });

  const nearTerm = buildNearTermScenarios({
    pointsMap,
    calibration: phase3Bundle.calibration,
    analogs: phase3Bundle.analogs,
    riskResult,
    newsTiltLogit,
    asOfDate: evalDate,
  });

  const mediumTerm = buildMediumTermScenarios({
    pointsMap,
    calibration: phase3Bundle.calibration,
    riskResult,
    weightOverrides: mediumWeights,
    asOfDate: evalDate,
  });

  const farFuture = buildFarFutureScenarios({
    pointsMap,
    asOfDate: evalDate,
    structuralDescriptionOverrides: structuralNotes,
  });

  const fanAndMc = buildFanAndMonteCarlo({
    pointsMap,
    analogs: phase3Bundle.analogs,
    riskResult,
    asOfDate: evalDate,
    mcPaths,
  });

  return {
    asOfDate: evalDate,
    computedAtUtc: new Date().toISOString(),
    compositeScore: riskResult.compositeScore,
    bandLabel: riskResult.band.name,
    nearTerm,
    mediumTerm,
    farFuture,
    fanAndMc,
  };
}

function upsertScenarioSnapshotRow(
  bundle: Phase4ScenariosBundle,
  db: BetterSQLite3Database<typeof schema>
): void {
  const probByCode = new Map(bundle.nearTerm.scenarios.map((s) => [s.id, s.probabilityPct]));
  const medObj: Record<string, number> = {};
  for (const m of bundle.mediumTerm.scenarios) {
    medObj[m.id] = m.probabilityPct;
  }

  const values = {
    asOfDate: bundle.asOfDate,
    computedAtUtc: bundle.computedAtUtc,
    compositeScore: bundle.compositeScore,
    nearGrindHigher: probByCode.get("A") ?? 0,
    nearChoppyRange: probByCode.get("B") ?? 0,
    nearHealthyCorrection: probByCode.get("C") ?? 0,
    nearBearLeg: probByCode.get("D") ?? 0,
    nearCrash: probByCode.get("E") ?? 0,
    mediumProbabilitiesJson: JSON.stringify(medObj),
    payloadJson: JSON.stringify(bundle),
  };

  db.insert(schema.scenarioSnapshots)
    .values(values)
    .onConflictDoUpdate({
      target: schema.scenarioSnapshots.asOfDate,
      set: {
        computedAtUtc: values.computedAtUtc,
        compositeScore: values.compositeScore,
        nearGrindHigher: values.nearGrindHigher,
        nearChoppyRange: values.nearChoppyRange,
        nearHealthyCorrection: values.nearHealthyCorrection,
        nearBearLeg: values.nearBearLeg,
        nearCrash: values.nearCrash,
        mediumProbabilitiesJson: values.mediumProbabilitiesJson,
        payloadJson: values.payloadJson,
      },
    })
    .run();
}

/**
 * Computes and caches the Phase 4 bundle cleanly into SQLite `calibration_cache` ("scenarios_v1")
 * and records an idempotent daily row inside `scenario_snapshots`.
 */
export function refreshPhase4ScenariosSnapshot(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  phase3Bundle?: Phase3CachedBundle;
  newsOverlay?: number;
  newsTiltLogit?: number;
}): Phase4ScenariosBundle {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap = loadAllSeriesPointsMap(sqlite);
  const phase3 = options?.phase3Bundle ?? getPhase3CachedBundle({ db, sqlite });
  const settings = getScenarioCustomizationSettings({ db });

  const bundle = computePhase4Bundle({
    pointsMap,
    phase3Bundle: phase3,
    mediumWeights: settings.mediumWeights,
    structuralNotes: settings.structuralNotes,
    newsOverlay: options?.newsOverlay,
    newsTiltLogit: options?.newsTiltLogit,
  });

  db.insert(schema.calibrationCache)
    .values({
      id: SCENARIO_CACHE_ID,
      asOfDate: bundle.asOfDate,
      computedAtUtc: bundle.computedAtUtc,
      payloadJson: JSON.stringify(bundle),
    })
    .onConflictDoUpdate({
      target: schema.calibrationCache.id,
      set: {
        asOfDate: bundle.asOfDate,
        computedAtUtc: bundle.computedAtUtc,
        payloadJson: JSON.stringify(bundle),
      },
    })
    .run();

  upsertScenarioSnapshotRow(bundle, db);
  return bundle;
}

/**
 * Generates trailing weekly causal scenario snapshots (no look-ahead) so the Scenario History
 * chart begins populated with real historical regime transitions rather than one dot.
 */
export function backfillScenarioHistorySnapshots(options?: {
  pointsBack?: number;
  stepTradingDays?: number;
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  phase3Bundle?: Phase3CachedBundle;
}): number {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap = loadAllSeriesPointsMap(sqlite);
  const spx = pointsMap.get("yahoo:^GSPC") ?? [];
  if (spx.length < 40) return 0;

  const phase3 = options?.phase3Bundle ?? getPhase3CachedBundle({ db, sqlite });
  const settings = getScenarioCustomizationSettings({ db });
  const pointsBack = options?.pointsBack ?? 24;
  const stepTd = options?.stepTradingDays ?? 5;
  const vectors = buildCausalCoreFeatures(pointsMap);

  const sampleIndices: number[] = [];
  for (
    let idx = spx.length - 1;
    idx >= Math.max(0, spx.length - 1 - pointsBack * stepTd);
    idx -= stepTd
  ) {
    sampleIndices.push(idx);
  }
  sampleIndices.reverse();

  let count = 0;
  for (const idx of sampleIndices) {
    const evalDate = spx[idx]!.observedAt.slice(0, 10);
    const truncated = new Map<string, SeriesPointLite[]>();
    for (const [k, pts] of pointsMap.entries()) {
      const slice = pts.filter((p) => p.observedAt.slice(0, 10) <= evalDate);
      if (slice.length > 0) truncated.set(k, slice);
    }

    const coreEval = evaluateCoreAtDate(vectors, evalDate);
    const matchingBucket =
      phase3.calibration.buckets.find(
        (b) => coreEval.coreScore >= b.minScore && coreEval.coreScore < b.maxScore
      ) ?? phase3.calibration.buckets[phase3.calibration.buckets.length - 1]!;

    const pointCal: CalibrationReport = {
      ...phase3.calibration,
      asOfDate: evalDate,
      currentCoreScore: coreEval.coreScore,
      currentBucketId: matchingBucket.bucketId,
      currentBucketLabel: matchingBucket.label,
    };

    const pointAnalogs: AnalogReport = {
      ...phase3.analogs,
      asOfDate: evalDate,
    };

    const risk = computeCompositeRiskFromSeriesMap(truncated, { asOfDate: evalDate });
    const near = buildNearTermScenarios({
      pointsMap: truncated,
      calibration: pointCal,
      analogs: pointAnalogs,
      riskResult: risk,
      asOfDate: evalDate,
    });
    const med = buildMediumTermScenarios({
      pointsMap: truncated,
      calibration: pointCal,
      riskResult: risk,
      weightOverrides: settings.mediumWeights,
      asOfDate: evalDate,
    });

    const probByCode = new Map(near.scenarios.map((s) => [s.id, s.probabilityPct]));
    const medObj: Record<string, number> = {};
    for (const m of med.scenarios) medObj[m.id] = m.probabilityPct;

    db.insert(schema.scenarioSnapshots)
      .values({
        asOfDate: evalDate,
        computedAtUtc: new Date().toISOString(),
        compositeScore: risk.compositeScore,
        nearGrindHigher: probByCode.get("A") ?? 0,
        nearChoppyRange: probByCode.get("B") ?? 0,
        nearHealthyCorrection: probByCode.get("C") ?? 0,
        nearBearLeg: probByCode.get("D") ?? 0,
        nearCrash: probByCode.get("E") ?? 0,
        mediumProbabilitiesJson: JSON.stringify(medObj),
        payloadJson: JSON.stringify({ historicalCausalSummary: true, asOfDate: evalDate }),
      })
      .onConflictDoNothing()
      .run();
    count += 1;
  }

  return count;
}

export function getPhase4CachedBundle(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): Phase4ScenariosBundle {
  if (getAppMode().mode === "DEMO" && !options?.db) {
    if (!cachedDemoPhase4) {
      const map = buildDemoHistorySeriesMap();
      const phase3 = getPhase3CachedBundle();
      cachedDemoPhase4 = computePhase4Bundle({
        pointsMap: map,
        phase3Bundle: phase3,
        mediumWeights: demoWeights,
        structuralNotes: demoStructuralNotes,
      });
    }
    return cachedDemoPhase4;
  }

  const db = options?.db ?? getDb();
  const cached = db
    .select()
    .from(schema.calibrationCache)
    .where(eq(schema.calibrationCache.id, SCENARIO_CACHE_ID))
    .get();

  if (cached) {
    try {
      return JSON.parse(cached.payloadJson) as Phase4ScenariosBundle;
    } catch {
      // Recompute below if corrupt JSON
    }
  }

  return refreshPhase4ScenariosSnapshot(options);
}

export function getScenarioHistory(options?: {
  limit?: number;
  db?: BetterSQLite3Database<typeof schema>;
}): ScenarioHistoryPoint[] {
  const limit = options?.limit ?? 60;
  if (getAppMode().mode === "DEMO" && !options?.db) {
    if (!demoHistoryCache) {
      const bundle = getPhase4CachedBundle();
      const a0 = bundle.nearTerm.scenarios.find((s) => s.id === "A")?.probabilityPct ?? 35;
      const b0 = bundle.nearTerm.scenarios.find((s) => s.id === "B")?.probabilityPct ?? 35;
      const c0 = bundle.nearTerm.scenarios.find((s) => s.id === "C")?.probabilityPct ?? 18;
      const d0 = bundle.nearTerm.scenarios.find((s) => s.id === "D")?.probabilityPct ?? 8;
      const medBase: Record<string, number> = {};
      for (const m of bundle.mediumTerm.scenarios) medBase[m.id] = m.probabilityPct;

      const pts: ScenarioHistoryPoint[] = [];
      const endMs = Date.parse(`${bundle.asOfDate}T00:00:00Z`);
      for (let i = 11; i >= 0; i -= 1) {
        const dt = new Date(endMs - i * 7 * 86_400_000).toISOString().slice(0, 10);
        const shift = Math.sin(i * 0.55) * 3.2;
        const a = Math.max(5, Math.round((a0 + shift) * 10) / 10);
        const b = Math.max(5, Math.round((b0 - shift * 0.6) * 10) / 10);
        const c = Math.max(3, Math.round((c0 - shift * 0.4) * 10) / 10);
        const d = d0;
        const e = Math.round((100 - a - b - c - d) * 10) / 10;
        pts.push({
          asOfDate: dt,
          compositeScore: Math.round((bundle.compositeScore - shift * 0.08) * 100) / 100,
          nearGrindHigher: a,
          nearChoppyRange: b,
          nearHealthyCorrection: c,
          nearBearLeg: d,
          nearCrash: Math.max(0.5, e),
          mediumProbabilities: medBase,
        });
      }
      demoHistoryCache = pts;
    }
    return demoHistoryCache.slice(-limit);
  }

  const db = options?.db ?? getDb();
  const rows = db
    .select()
    .from(schema.scenarioSnapshots)
    .orderBy(desc(schema.scenarioSnapshots.asOfDate))
    .limit(limit)
    .all()
    .reverse();

  return rows.map((r) => {
    let med: Record<string, number> = {};
    try {
      med = JSON.parse(r.mediumProbabilitiesJson) as Record<string, number>;
    } catch {
      med = {};
    }
    return {
      asOfDate: r.asOfDate,
      compositeScore: r.compositeScore,
      nearGrindHigher: r.nearGrindHigher,
      nearChoppyRange: r.nearChoppyRange,
      nearHealthyCorrection: r.nearHealthyCorrection,
      nearBearLeg: r.nearBearLeg,
      nearCrash: r.nearCrash,
      mediumProbabilities: med,
    };
  });
}
