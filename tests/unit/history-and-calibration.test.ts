import { describe, expect, it } from "vitest";
import { createDbConnection } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { upsertSeriesPayload } from "@/lib/ingestion/store";
import { SERIES_MAP } from "@/config/series-catalog";
import { computeAnalogReport } from "@/lib/risk/analogs";
import { buildCalibrationReport } from "@/lib/risk/calibration";
import { evaluateCorePointInTimeStrict } from "@/lib/risk/core-model";
import { detectHistoricalCrashEpisodes } from "@/lib/risk/episodes";
import {
  refreshPhase3HistoryAndCalibration,
  updateCrashEpisodeNote,
} from "@/lib/risk/history-cache";

describe("Phase 3: Core Calibration, No-Look-Ahead Guard, Crash Episodes, and Analogs", () => {
  it("enforces strict zero-look-ahead bias when future series observations are violently mutated", () => {
    const baseMap = buildDemoHistorySeriesMap();
    const evalDate = "2008-09-12";

    const cleanCore = evaluateCorePointInTimeStrict(baseMap, evalDate);
    const cleanAnalogs = computeAnalogReport(baseMap, { evalDateOverride: evalDate });

    // Inject catastrophic fake observations strictly AFTER evalDate across all series
    const mutated = new Map<string, Array<{ observedAt: string; value: number }>>();
    for (const [seriesId, pts] of baseMap.entries()) {
      mutated.set(
        seriesId,
        pts.map((pt) => {
          if (pt.observedAt.slice(0, 10) <= evalDate) return { ...pt };
          return {
            observedAt: pt.observedAt,
            value: seriesId.includes("GSPC") ? 120 : 999,
          };
        })
      );
    }

    const mutatedCore = evaluateCorePointInTimeStrict(mutated, evalDate);
    const mutatedAnalogs = computeAnalogReport(mutated, { evalDateOverride: evalDate });

    expect(mutatedCore).toEqual(cleanCore);
    expect(mutatedAnalogs.topAnalogs.map((a) => a.date)).toEqual(
      cleanAnalogs.topAnalogs.map((a) => a.date)
    );
    expect(mutatedAnalogs.topAnalogs.map((a) => a.distance)).toEqual(
      cleanAnalogs.topAnalogs.map((a) => a.distance)
    );
  });

  it("detects >=15% crash episodes automatically including secondary cycles without hardcoding", () => {
    const pts: Array<{ observedAt: string; value: number }> = [];
    const pushDay = (iso: string, value: number) =>
      pts.push({ observedAt: `${iso}T00:00:00.000Z`, value });

    // Build synthetic cycle:
    // Episode 1: Peak 1999-01-01 (1000) -> Trough 1999-04-01 (700, -30%) -> Rebound +40% to 980 (below 1000!)
    // Episode 2: Sub-cycle Peak 2000-02-01 (980) -> Trough 2000-05-01 (784, -20%) -> Full recovery >= 1000 on 2001-01-01
    pushDay("1999-01-01", 1000);
    pushDay("1999-02-01", 880);
    pushDay("1999-04-01", 700);
    pushDay("1999-10-01", 860);
    pushDay("2000-02-01", 980);
    pushDay("2000-05-01", 784);
    pushDay("2000-10-01", 910);
    pushDay("2001-01-01", 1020);

    const syntheticMap = new Map([["yahoo:^GSPC", pts]]);
    const episodes = detectHistoricalCrashEpisodes(syntheticMap);

    expect(episodes.length).toBe(2);
    // Ordered newest peak first
    expect(episodes[0]?.peakDate).toBe("2000-02-01");
    expect(episodes[0]?.troughDate).toBe("2000-05-01");
    expect(episodes[0]?.depthPct).toBeCloseTo(-20, 1);
    expect(episodes[0]?.recoveryDate).toBe("2001-01-01");

    expect(episodes[1]?.peakDate).toBe("1999-01-01");
    expect(episodes[1]?.troughDate).toBe("1999-04-01");
    expect(episodes[1]?.depthPct).toBeCloseTo(-30, 1);
    expect(episodes[1]?.recoveryDate).toBe("2001-01-01");
  });

  it("enforces >=60 trading-day minimum separation across selected historical analogs", () => {
    const map = buildDemoHistorySeriesMap();
    const analogs = computeAnalogReport(map, {
      targetAnalogCount: 20,
      minSpacingTradingDays: 60,
    });

    expect(analogs.analogCount).toBeGreaterThanOrEqual(10);
    expect(analogs.topAnalogs.length).toBe(5);
    expect(analogs.topAnalogs[0]!.rebasedPath[0]?.value).toBe(100);

    const spxDates = (map.get("yahoo:^GSPC") ?? []).map((p) => p.observedAt.slice(0, 10));
    const idxByDate = new Map(spxDates.map((d, idx) => [d, idx]));

    for (let i = 0; i < analogs.allAnalogs.length; i += 1) {
      for (let j = i + 1; j < analogs.allAnalogs.length; j += 1) {
        const idxA = idxByDate.get(analogs.allAnalogs[i]!.date)!;
        const idxB = idxByDate.get(analogs.allAnalogs[j]!.date)!;
        expect(Math.abs(idxA - idxB)).toBeGreaterThanOrEqual(60);
      }
    }
  });

  it("calibrates 1990+ buckets with block-bootstrap ranges, low-confidence tags, ROC/AUC, and capped logit news tilt", () => {
    const map = buildDemoHistorySeriesMap();
    const baseCal = buildCalibrationReport(map, { newsOverlay: 0 });
    const highNewsCal = buildCalibrationReport(map, { newsOverlay: 0.75 });

    expect(baseCal.headlineCards).toHaveLength(3);
    for (const card of baseCal.headlineCards) {
      expect(card.baseRange[0]).toBeLessThanOrEqual(card.baseProbPct);
      expect(card.baseRange[1]).toBeGreaterThanOrEqual(card.baseProbPct);
      expect(card.independentEpisodes).toBeGreaterThanOrEqual(0);
    }

    // Positive news risk overlay strictly increases or maintains tilted probabilities
    for (let i = 0; i < 3; i += 1) {
      expect(highNewsCal.headlineCards[i]!.tiltedProbPct).toBeGreaterThanOrEqual(
        baseCal.headlineCards[i]!.baseProbPct
      );
    }

    expect(baseCal.rocAuc15in6m).not.toBeNull();
    expect(baseCal.rocAuc15in6m!).toBeGreaterThan(0.5);
    expect(baseCal.reliability15in6m.length).toBeGreaterThanOrEqual(3);

    // Confirm Severe bucket triggers lowConfidence when fewer than 5 independent episodes exist
    const severe = baseCal.buckets.find((b) => b.bucketId === "severe")!;
    expect(severe.lowConfidence).toBe(true);
  }, 15_000);

  it("persists user-edited crash episode notes across refreshes in SQLite", () => {
    const { db, sqlite } = createDbConnection(":memory:");
    try {
      const demoMap = buildDemoHistorySeriesMap();
      const seriesToLoad = [
        "yahoo:^GSPC",
        "shiller:SP_PRICE",
        "shiller:CAPE",
        "shiller:CPI",
        "shiller:RATE",
        "fred:VIXCLS",
        "fred:BAA10Y",
        "fred:T10Y2Y",
        "fred:UNRATE",
        "fred:SAHMREALTIME",
        "fred:CPIAUCSL",
      ];

      for (const id of seriesToLoad) {
        const meta = SERIES_MAP.get(id);
        const pts = demoMap.get(id) ?? [];
        if (!meta || pts.length === 0) continue;
        upsertSeriesPayload(
          {
            seriesId: meta.seriesId,
            provider: meta.provider,
            externalId: meta.externalId,
            name: meta.name,
            category: meta.category,
            unit: meta.unit,
            frequency: meta.frequency,
            sourceName: meta.sourceName,
            sourceUrl: meta.sourceUrl,
            isDelayed: meta.isDelayed,
            lastVerifiedAt: meta.lastVerifiedAt,
            points: pts.map((p) => ({ ...p, rawUnit: meta.rawUnit })),
          },
          sqlite
        );
      }

      refreshPhase3HistoryAndCalibration({ db, sqlite });
      const rows = db.select().from(schema.crashEpisodes).all();
      expect(rows.length).toBeGreaterThan(5);

      const targetId = rows[0]!.id;
      const customNote = "Custom portfolio-note test preserved across refresh";
      const upd = updateCrashEpisodeNote(targetId, customNote, db);
      expect(upd.ok).toBe(true);

      // Re-run full crash episode detection & refresh
      refreshPhase3HistoryAndCalibration({ db, sqlite });
      const refreshedRows = db.select().from(schema.crashEpisodes).all();
      const reloaded = refreshedRows.find((r) => r.id === targetId)!;
      expect(reloaded.isNoteEdited).toBe(true);
      expect(reloaded.causeNote).toBe(customNote);
    } finally {
      sqlite.close();
    }
  });
});
