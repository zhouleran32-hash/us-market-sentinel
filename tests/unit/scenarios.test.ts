import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDbConnection } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { computeAnalogReport } from "@/lib/risk/analogs";
import { buildCalibrationReport } from "@/lib/risk/calibration";
import { type Phase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { buildFanAndMonteCarlo } from "@/lib/scenarios/fan-and-montecarlo";
import { buildFarFutureScenarios } from "@/lib/scenarios/far-future";
import { buildMediumTermScenarios } from "@/lib/scenarios/medium-term";
import { buildNearTermScenarios } from "@/lib/scenarios/near-term";
import {
  computePhase4Bundle,
  getScenarioCustomizationSettings,
  saveScenarioCustomizationSettings,
} from "@/lib/scenarios/snapshots";
import { evaluateStressScenario, runReverseStressTest } from "@/lib/scenarios/stress-lab";
import { estimateQqqDownsideBeta } from "@/lib/scenarios/utils";

describe("Phase 4 Scenario Engine, Monte Carlo & Stress Lab", () => {
  const demoMap = buildDemoHistorySeriesMap();
  const calibration = buildCalibrationReport(demoMap);
  const analogs = computeAnalogReport(demoMap);
  const baseRisk = computeCompositeRiskFromSeriesMap(demoMap, { asOfDate: calibration.asOfDate });
  const phase3Bundle: Phase3CachedBundle = {
    asOfDate: calibration.asOfDate,
    computedAtUtc: "2026-11-25T12:00:00.000Z",
    calibration,
    analogs,
  };

  it("produces mutually exclusive Near-Term (1-3M) scenarios summing to 100.0% and reconciling with thresholds", () => {
    const report = buildNearTermScenarios({
      pointsMap: demoMap,
      calibration,
      analogs,
      riskResult: baseRisk,
    });

    expect(report.scenarios).toHaveLength(5);
    const total = report.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);
    expect(total).toBeCloseTo(100.0, 1);

    const byCode = new Map(report.scenarios.map((s) => [s.code, s]));
    const probC = byCode.get("C")!.probabilityPct;
    const probD = byCode.get("D")!.probabilityPct;
    const probE = byCode.get("E")!.probabilityPct;

    expect(probE).toBeCloseTo(report.thresholds.p30Pct, 1);
    expect(probD + probE).toBeCloseTo(report.thresholds.p20Pct, 1);
    expect(probC + probD + probE).toBeCloseTo(report.thresholds.p10Pct, 1);

    for (const sc of report.scenarios) {
      expect(sc.uncertaintyRangePct[0]).toBeLessThanOrEqual(sc.probabilityPct);
      expect(sc.uncertaintyRangePct[1]).toBeGreaterThanOrEqual(sc.probabilityPct);
      expect(sc.signals.length).toBeGreaterThanOrEqual(2);
      expect(sc.formulaAudit.formulaText).toContain(`How we got ${sc.probabilityPct}%`);
    }
  });

  it("computes Medium-Term (6-12M) softmax probabilities summing to 100.0% and responding to driver weights", () => {
    const base = buildMediumTermScenarios({
      pointsMap: demoMap,
      calibration,
      riskResult: baseRisk,
    });

    const sum = base.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);
    expect(sum).toBeCloseTo(100.0, 1);
    expect(base.scenarios).toHaveLength(5);

    const baseRateShock = base.scenarios.find((s) => s.id === "rate_shock")!.probabilityPct;
    const boosted = buildMediumTermScenarios({
      pointsMap: demoMap,
      calibration,
      riskResult: baseRisk,
      weightOverrides: {
        rate_shock: {
          rising_10y_yield: 2.5,
          sticky_inflation: 2.5,
          tight_real_yield: 2.5,
          hawkish_fed_gap: 2.5,
        },
        soft_landing: {
          benign_credit: 0.2,
          benign_vol: 0.2,
          no_recession_trigger: 0.2,
          positive_trend: 0.2,
        },
      },
    });
    const boostedRateShock = boosted.scenarios.find((s) => s.id === "rate_shock")!.probabilityPct;
    expect(boostedRateShock).not.toEqual(baseRateShock);
    expect(boosted.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0)).toBeCloseTo(100.0, 1);
  });

  it("computes Far-Future CAPE deciles and Structural Scenarios dynamically from historical Shiller series", () => {
    const far = buildFarFutureScenarios({ pointsMap: demoMap, asOfDate: calibration.asOfDate });
    expect(far.capeDeciles).toHaveLength(10);
    expect(far.capeDeciles.some((d) => d.isCurrentDecile)).toBe(true);
    expect(far.regimeMatrix).toHaveLength(9);
    expect(far.regimeMatrix.some((c) => c.isCurrentRegime)).toBe(true);
    expect(far.structuralScenarios).toHaveLength(5);

    const firstSpan = far.structuralScenarios.find((s) => s.id === "ai_capex_boom")!;
    expect(firstSpan.real10yMedianPct).not.toBeNull();
    expect(firstSpan.spanWorstRealDrawdownPct).not.toBeNull();

    // Verify dynamic computation (not hardcoded): scaling shiller:TRP slope in 1982-1999 changes output
    const alteredMap = new Map(demoMap);
    const alteredTrp = (demoMap.get("shiller:TRP") ?? []).map((p) => {
      const y = Number(p.observedAt.slice(0, 4));
      return y >= 1982 && y <= 2005 ? { ...p, value: p.value * Math.exp(0.03 * (y - 1982)) } : p;
    });
    alteredMap.set("shiller:TRP", alteredTrp);
    const alteredFar = buildFarFutureScenarios({
      pointsMap: alteredMap,
      asOfDate: calibration.asOfDate,
    });
    const alteredSpan = alteredFar.structuralScenarios.find((s) => s.id === "ai_capex_boom")!;
    expect(alteredSpan.real10yMedianPct).not.toEqual(firstSpan.real10yMedianPct);
  });

  it("estimates QQQ downside beta (and falls back cleanly to 1.30 on short history)", () => {
    const empirical = estimateQqqDownsideBeta(demoMap, calibration.asOfDate);
    expect(empirical.usedFallback).toBe(false);
    expect(empirical.beta).toBeGreaterThanOrEqual(1.1);
    expect(empirical.beta).toBeLessThanOrEqual(1.8);

    const shortMap = new Map(demoMap);
    shortMap.set("yahoo:QQQ", (demoMap.get("yahoo:QQQ") ?? []).slice(-20));
    const fallback = estimateQqqDownsideBeta(shortMap, calibration.asOfDate);
    expect(fallback.usedFallback).toBe(true);
    expect(fallback.beta).toBe(1.3);
  });

  it("runs 10,000-path two-regime Monte Carlo monotonically ordered by risk score & horizon", () => {
    const lowRisk = { ...baseRisk, compositeScore: 2.0 };
    const highRisk = { ...baseRisk, compositeScore: 8.5 };

    const lowFan = buildFanAndMonteCarlo({
      pointsMap: demoMap,
      analogs,
      riskResult: lowRisk,
      mcPaths: 10_000,
    });
    const highFan = buildFanAndMonteCarlo({
      pointsMap: demoMap,
      analogs,
      riskResult: highRisk,
      mcPaths: 10_000,
    });

    expect(lowFan.mcPaths).toBe(10_000);
    expect(highFan.initialStressedWeightPct).toBeGreaterThan(lowFan.initialStressedWeightPct);

    // Check monotonic touch ordering by threshold & horizon on high-risk scenario
    const t3 = highFan.touchProbabilities.find((t) => t.horizonLabel === "3M")!;
    const t12 = highFan.touchProbabilities.find((t) => t.horizonLabel === "12M")!;
    expect(t12.mcTouch10Pct).toBeGreaterThanOrEqual(t12.mcTouch20Pct);
    expect(t12.mcTouch20Pct).toBeGreaterThanOrEqual(t12.mcTouch30Pct);
    expect(t12.mcTouch20Pct).toBeGreaterThanOrEqual(t3.mcTouch20Pct);

    const low12 = lowFan.touchProbabilities.find((t) => t.horizonLabel === "12M")!;
    expect(t12.mcTouch20Pct).toBeGreaterThan(low12.mcTouch20Pct);
    expect(highFan.keyLevels.some((k) => k.symbol === "SPX")).toBe(true);
    expect(highFan.keyLevels.some((k) => k.symbol === "QQQ")).toBe(true);
  });

  it("increases risk under Stress Lab shocks and converges > 9.0 under Reverse Stress Test", () => {
    const stressed = evaluateStressScenario({
      pointsMap: demoMap,
      baseRisk,
      calibration,
      analogs,
      shocks: {
        hyOasDeltaBps: 250,
        vixDeltaPts: 22,
        yield10yDeltaBps: 80,
        oilDeltaPct: 35,
        unrateDeltaPp: 1.2,
        capeShockPct: -15,
      },
    });

    expect(stressed.stressed.compositeScore).toBeGreaterThan(stressed.baseline.compositeScore);
    const baseCrash = stressed.baseline.nearTerm
      .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
      .reduce((a, b) => a + b.probabilityPct, 0);
    const stressCrash = stressed.stressed.nearTerm
      .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
      .reduce((a, b) => a + b.probabilityPct, 0);
    expect(stressCrash).toBeGreaterThanOrEqual(baseCrash);

    const rev = runReverseStressTest({
      pointsMap: demoMap,
      baseRisk,
      calibration,
      analogs,
      targetScore: 9.0,
    });
    expect(rev.reverseStress).toBeDefined();
    expect(rev.reverseStress!.reachedTarget).toBe(true);
    expect(rev.stressed.compositeScore).toBeGreaterThan(9.0);
  }, 15_000);

  it("persists scenario_snapshots idempotently and stores editable notes/weights in SQLite", () => {
    const { db, sqlite } = createDbConnection(":memory:");
    const bundle = computePhase4Bundle({
      pointsMap: demoMap,
      phase3Bundle,
      mcPaths: 1000,
    });

    const insertSnap = () => {
      const probMap = new Map(bundle.nearTerm.scenarios.map((s) => [s.id, s.probabilityPct]));
      db.insert(schema.scenarioSnapshots)
        .values({
          asOfDate: bundle.asOfDate,
          computedAtUtc: bundle.computedAtUtc,
          compositeScore: bundle.compositeScore,
          nearGrindHigher: probMap.get("A") ?? 0,
          nearChoppyRange: probMap.get("B") ?? 0,
          nearHealthyCorrection: probMap.get("C") ?? 0,
          nearBearLeg: probMap.get("D") ?? 0,
          nearCrash: probMap.get("E") ?? 0,
          mediumProbabilitiesJson: "{}",
          payloadJson: "{}",
        })
        .onConflictDoUpdate({
          target: schema.scenarioSnapshots.asOfDate,
          set: { compositeScore: bundle.compositeScore },
        })
        .run();
    };

    insertSnap();
    insertSnap();
    const rows = db
      .select()
      .from(schema.scenarioSnapshots)
      .where(eq(schema.scenarioSnapshots.asOfDate, bundle.asOfDate))
      .all();
    expect(rows).toHaveLength(1);

    saveScenarioCustomizationSettings(
      {
        structuralNotes: { valuation_mean_reversion: "Custom test thesis note." },
      },
      { db }
    );
    const loaded = getScenarioCustomizationSettings({ db });
    expect(loaded.structuralNotes.valuation_mean_reversion).toBe("Custom test thesis note.");

    sqlite.close();
  });
});
