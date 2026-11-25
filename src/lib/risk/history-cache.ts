import type Database from "better-sqlite3";
import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { computeAnalogReport, type AnalogReport } from "@/lib/risk/analogs";
import { buildCalibrationReport, type CalibrationReport } from "@/lib/risk/calibration";
import {
  compareTodayToEpisodePeak,
  detectHistoricalCrashEpisodes,
  type DetectedCrashEpisode,
  type PeakSimilarityComparison,
} from "@/lib/risk/episodes";

const CORE_CACHE_ID = "core_v1";

export interface Phase3CachedBundle {
  asOfDate: string;
  computedAtUtc: string;
  calibration: CalibrationReport;
  analogs: AnalogReport;
}

export interface EpisodeWithComparison extends DetectedCrashEpisode {
  isNoteEdited: boolean;
  similarity: PeakSimilarityComparison;
}

let cachedDemoBundle: { bundle: Phase3CachedBundle; episodes: EpisodeWithComparison[] } | null =
  null;
const demoEditedNotes = new Map<string, string>();

function getDemoPhase3Data(): {
  bundle: Phase3CachedBundle;
  episodes: EpisodeWithComparison[];
} {
  if (!cachedDemoBundle) {
    const map = buildDemoHistorySeriesMap();
    const calibration = buildCalibrationReport(map);
    const analogs = computeAnalogReport(map);
    const detected = detectHistoricalCrashEpisodes(map);
    const episodes: EpisodeWithComparison[] = detected.map((ep) => ({
      ...ep,
      isNoteEdited: demoEditedNotes.has(ep.id),
      causeNote: demoEditedNotes.get(ep.id) ?? ep.causeNote,
      similarity: compareTodayToEpisodePeak(ep, map),
    }));

    cachedDemoBundle = {
      bundle: {
        asOfDate: calibration.asOfDate,
        computedAtUtc: "2026-11-25T12:00:00.000Z",
        calibration,
        analogs,
      },
      episodes,
    };
  }

  return {
    bundle: cachedDemoBundle.bundle,
    episodes: cachedDemoBundle.episodes.map((ep) => ({
      ...ep,
      isNoteEdited: demoEditedNotes.has(ep.id),
      causeNote: demoEditedNotes.get(ep.id) ?? ep.causeNote,
    })),
  };
}

/**
 * Re-detect all >=15% crash episodes, preserve any user-edited notes, and cache Core Calibration + Analogs in SQLite.
 */
export function refreshPhase3HistoryAndCalibration(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): Phase3CachedBundle {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const pointsMap = loadAllSeriesPointsMap(sqlite);

  const detected = detectHistoricalCrashEpisodes(pointsMap);
  const existingNotes = new Map<string, { causeNote: string; isNoteEdited: boolean }>();
  const existingRows = db.select().from(schema.crashEpisodes).all();
  for (const row of existingRows) {
    existingNotes.set(row.id, {
      causeNote: row.causeNote,
      isNoteEdited: row.isNoteEdited,
    });
  }

  const now = new Date().toISOString();
  for (const ep of detected) {
    const existing = existingNotes.get(ep.id);
    const preserveNote = Boolean(existing?.isNoteEdited);
    db.insert(schema.crashEpisodes)
      .values({
        id: ep.id,
        label: ep.label,
        sourceBasis: ep.sourceBasis,
        peakDate: ep.peakDate,
        troughDate: ep.troughDate,
        recoveryDate: ep.recoveryDate,
        peakPrice: ep.peakPrice,
        troughPrice: ep.troughPrice,
        depthPct: ep.depthPct,
        daysDown: ep.daysDown,
        daysToRecovery: ep.daysToRecovery,
        peakVectorJson: JSON.stringify({
          coreScore: ep.peakCoreScore,
          values: ep.peakVector,
        }),
        troughVectorJson: JSON.stringify({
          coreScore: ep.troughCoreScore,
          values: ep.troughVector,
        }),
        causeNote: preserveNote && existing ? existing.causeNote : ep.causeNote,
        isNoteEdited: preserveNote,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.crashEpisodes.id,
        set: {
          label: ep.label,
          sourceBasis: ep.sourceBasis,
          peakDate: ep.peakDate,
          troughDate: ep.troughDate,
          recoveryDate: ep.recoveryDate,
          peakPrice: ep.peakPrice,
          troughPrice: ep.troughPrice,
          depthPct: ep.depthPct,
          daysDown: ep.daysDown,
          daysToRecovery: ep.daysToRecovery,
          peakVectorJson: JSON.stringify({
            coreScore: ep.peakCoreScore,
            values: ep.peakVector,
          }),
          troughVectorJson: JSON.stringify({
            coreScore: ep.troughCoreScore,
            values: ep.troughVector,
          }),
          causeNote: preserveNote && existing ? existing.causeNote : ep.causeNote,
          updatedAt: now,
        },
      })
      .run();
  }

  const calibration = buildCalibrationReport(pointsMap);
  const analogs = computeAnalogReport(pointsMap);
  const bundle: Phase3CachedBundle = {
    asOfDate: calibration.asOfDate,
    computedAtUtc: now,
    calibration,
    analogs,
  };

  db.insert(schema.calibrationCache)
    .values({
      id: CORE_CACHE_ID,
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

  return bundle;
}

export function getPhase3CachedBundle(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): Phase3CachedBundle {
  const mode = getAppMode();
  if (mode.mode === "DEMO") {
    return getDemoPhase3Data().bundle;
  }

  const db = options?.db ?? getDb();
  const cached = db
    .select()
    .from(schema.calibrationCache)
    .where(eq(schema.calibrationCache.id, CORE_CACHE_ID))
    .get();

  if (cached) {
    try {
      return JSON.parse(cached.payloadJson) as Phase3CachedBundle;
    } catch {
      // Fall through to clean recomputation
    }
  }

  return refreshPhase3HistoryAndCalibration(options);
}

export function getHistoryEpisodesPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): {
  mode: "DEMO" | "LIVE";
  bundle: Phase3CachedBundle;
  episodes: EpisodeWithComparison[];
  spxLongHistory: Array<{ time: string; value: number }>;
} {
  const appMode = getAppMode();
  if (appMode.mode === "DEMO") {
    const demo = getDemoPhase3Data();
    const map = buildDemoHistorySeriesMap();
    const spxPts = (map.get("yahoo:^GSPC") ?? []).map((p) => ({
      time: p.observedAt.slice(0, 10),
      value: p.value,
    }));
    return {
      mode: "DEMO",
      bundle: demo.bundle,
      episodes: demo.episodes,
      spxLongHistory: spxPts,
    };
  }

  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const bundle = getPhase3CachedBundle({ db, sqlite });

  let rows = db
    .select()
    .from(schema.crashEpisodes)
    .orderBy(desc(schema.crashEpisodes.peakDate))
    .all();

  if (rows.length === 0) {
    refreshPhase3HistoryAndCalibration({ db, sqlite });
    rows = db
      .select()
      .from(schema.crashEpisodes)
      .orderBy(desc(schema.crashEpisodes.peakDate))
      .all();
  }

  const pointsMap = loadAllSeriesPointsMap(sqlite);
  const episodes: EpisodeWithComparison[] = rows.map((row) => {
    const peakParsed = JSON.parse(row.peakVectorJson) as {
      coreScore: number;
      values: Record<string, number | null>;
    };
    const troughParsed = JSON.parse(row.troughVectorJson) as {
      coreScore: number;
      values: Record<string, number | null>;
    };

    const ep: DetectedCrashEpisode = {
      id: row.id,
      label: row.label,
      sourceBasis: row.sourceBasis as "spx_daily" | "shiller_monthly",
      peakDate: row.peakDate,
      troughDate: row.troughDate,
      recoveryDate: row.recoveryDate,
      peakPrice: row.peakPrice,
      troughPrice: row.troughPrice,
      depthPct: row.depthPct,
      daysDown: row.daysDown,
      daysToRecovery: row.daysToRecovery,
      peakVector: peakParsed.values ?? {},
      troughVector: troughParsed.values ?? {},
      peakCoreScore: peakParsed.coreScore ?? 0,
      troughCoreScore: troughParsed.coreScore ?? 0,
      causeNote: row.causeNote,
    };

    return {
      ...ep,
      isNoteEdited: row.isNoteEdited,
      similarity: compareTodayToEpisodePeak(ep, pointsMap),
    };
  });

  const rawSpx = pointsMap.get("yahoo:^GSPC") ?? [];
  // Sample weekly (~5 trading days) after 1950 so long-history TradingView chart paints rapidly
  const spxLongHistory: Array<{ time: string; value: number }> = [];
  for (let i = 0; i < rawSpx.length; i += 5) {
    spxLongHistory.push({
      time: rawSpx[i]!.observedAt.slice(0, 10),
      value: rawSpx[i]!.value,
    });
  }
  const lastPt = rawSpx.at(-1);
  if (lastPt && spxLongHistory.at(-1)?.time !== lastPt.observedAt.slice(0, 10)) {
    spxLongHistory.push({
      time: lastPt.observedAt.slice(0, 10),
      value: lastPt.value,
    });
  }

  return {
    mode: "LIVE",
    bundle,
    episodes,
    spxLongHistory,
  };
}

export function updateCrashEpisodeNote(
  episodeId: string,
  causeNote: string,
  db?: BetterSQLite3Database<typeof schema>
): { ok: boolean; causeNote: string } {
  const mode = getAppMode();
  const cleanNote = causeNote.trim();
  if (!db && mode.mode === "DEMO") {
    demoEditedNotes.set(episodeId, cleanNote);
    return { ok: true, causeNote: cleanNote };
  }

  const targetDb = db ?? getDb();
  const now = new Date().toISOString();
  const existing = targetDb
    .select()
    .from(schema.crashEpisodes)
    .where(eq(schema.crashEpisodes.id, episodeId))
    .get();
  if (!existing) {
    return { ok: false, causeNote: cleanNote };
  }

  targetDb
    .update(schema.crashEpisodes)
    .set({
      causeNote: cleanNote,
      isNoteEdited: true,
      updatedAt: now,
    })
    .where(eq(schema.crashEpisodes.id, episodeId))
    .run();

  return { ok: true, causeNote: cleanNote };
}
