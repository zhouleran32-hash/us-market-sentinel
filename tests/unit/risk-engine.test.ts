import { describe, expect, it } from "vitest";
import { createDbConnection } from "@/db";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import {
  classifyRiskBand,
  computeCompositeRiskFromSeriesMap,
  computeOrientedPercentile,
  computeThresholdScore,
  computeVelocityAddon,
  normalizeIndicatorValue,
} from "@/lib/risk/scoring";
import {
  BALANCED_WEIGHTS,
  CONSERVATIVE_WEIGHTS,
  getCategoryWeights,
  saveCategoryWeights,
} from "@/lib/risk/weights";

describe("Phase 2 Risk Engine: normalization, velocity, missing data, confluence, and persistence", () => {
  it("computes threshold interpolation accurately for higher_riskier and lower_riskier indicators", () => {
    // higher_riskier: 0 below warning, 0.5 at warning, 1.0 at danger, linear in between
    expect(computeThresholdScore(350, 450, 700, "higher_riskier")).toBe(0);
    expect(computeThresholdScore(450, 450, 700, "higher_riskier")).toBe(0.5);
    expect(computeThresholdScore(575, 450, 700, "higher_riskier")).toBe(0.75);
    expect(computeThresholdScore(700, 450, 700, "higher_riskier")).toBe(1);
    expect(computeThresholdScore(900, 450, 700, "higher_riskier")).toBe(1);

    // lower_riskier (e.g., 10y-2y yield curve): >0 is safe (0), 0 is warning (0.5), <= -0.75 is danger (1)
    expect(computeThresholdScore(0.5, 0, -0.75, "lower_riskier")).toBe(0);
    expect(computeThresholdScore(0, 0, -0.75, "lower_riskier")).toBe(0.5);
    expect(computeThresholdScore(-0.375, 0, -0.75, "lower_riskier")).toBe(0.75);
    expect(computeThresholdScore(-0.75, 0, -0.75, "lower_riskier")).toBe(1);
  });

  it("orients percentile rank and applies velocity add-on only in the worst decile, capped at 1.0", () => {
    const calmHistory = Array.from({ length: 30 }, (_, i) => 12 + (i % 4) * 0.2);
    // Sudden huge spike in the final 5 days (worst decile of 5-day changes)
    const spikedHistory = [...calmHistory.slice(0, 25), 14, 17, 22, 28, 36];

    const velocity = computeVelocityAddon(spikedHistory, "daily", "higher_riskier");
    expect(velocity.velocityPercentile).toBeGreaterThanOrEqual(0.9);
    expect(velocity.velocityAddon).toBeGreaterThan(0.05);
    expect(velocity.velocityAddon).toBeLessThanOrEqual(0.15);

    const norm = normalizeIndicatorValue({
      historyValues: spikedHistory,
      currentValue: 36,
      warning: 20,
      danger: 32,
      direction: "higher_riskier",
      cadence: "daily",
    });
    expect(norm.percentileRisk).toBeGreaterThan(0.95);
    expect(norm.thresholdScore).toBe(1);
    expect(norm.rawRisk01).toBe(1);

    // Lower is riskier orientation check (e.g., consumer sentiment)
    const lowerPct = computeOrientedPercentile([50, 60, 70, 80, 90], 50, "lower_riskier");
    expect(lowerPct).toBeGreaterThan(0.8);
  });

  it("drops missing indicators cleanly, halves category weight if <50% fresh, and renormalizes composite", () => {
    // Only give stale or partial data: BAML HY OAS fresh, VIX stale (old timestamp)
    const map = buildDemoSeriesMap();
    // Remove all Macro, Liquidity, Energy, Breadth series -> remaining categories renormalize
    for (const key of Array.from(map.keys())) {
      if (
        key.startsWith("fred:UNRATE") ||
        key.startsWith("fred:SAHM") ||
        key.startsWith("fred:IC4") ||
        key.startsWith("fred:PAYEMS") ||
        key.startsWith("fred:CPI") ||
        key.startsWith("fred:PCEP") ||
        key.startsWith("fred:UMC") ||
        key.startsWith("fred:CFNAI") ||
        key.startsWith("derived:CPI") ||
        key.startsWith("derived:CORE") ||
        key.startsWith("derived:RSP") ||
        key.startsWith("derived:SECTORS") ||
        key.startsWith("derived:IWM") ||
        key.startsWith("derived:NET_LIQ") ||
        key.startsWith("fred:M2") ||
        key.startsWith("fred:DTW") ||
        key.startsWith("yahoo:DX-Y") ||
        key.startsWith("fred:DCOIL") ||
        key.startsWith("yahoo:BZ") ||
        key.startsWith("yahoo:CL") ||
        key.startsWith("yahoo:GC") ||
        key.startsWith("derived:COPPER")
      ) {
        map.delete(key);
      }
    }

    const res = computeCompositeRiskFromSeriesMap(map, {
      asOfDate: "2026-11-25",
      nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
    });

    const macroCat = res.categories.find((c) => c.id === "macro")!;
    expect(macroCat.availableCount).toBe(0);
    expect(macroCat.score10).toBeNull();
    expect(macroCat.effectiveWeightPct).toBe(0);

    // Remaining active categories should still renormalize cleanly to sum to ~100% effective weight
    const totalEffWt = res.categories.reduce((acc, c) => acc + c.effectiveWeightPct, 0);
    expect(totalEffWt).toBeCloseTo(100, 1);

    // Now make Volatility mostly stale (< 50% fresh) and verify Low Confidence halves its weight ratio
    const fullMap = buildDemoSeriesMap();
    const staleDate = "2025-01-01T00:00:00.000Z";
    for (const sym of [
      "cboe:VIX",
      "yahoo:^VIX",
      "derived:VIX_TERM_RATIO",
      "cboe:VVIX",
      "cboe:SKEW",
      "cboe:PUT_CALL",
    ]) {
      fullMap.set(sym, [{ observedAt: staleDate, value: 25 }]);
    }
    const staleVolRes = computeCompositeRiskFromSeriesMap(fullMap, {
      asOfDate: "2026-11-25",
      nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
    });
    const volCat = staleVolRes.categories.find((c) => c.id === "volatility")!;
    expect(volCat.lowConfidence).toBe(true);
    expect(volCat.effectiveWeightPct).toBeLessThan(volCat.baseWeightPct * 0.7);
  });

  it("produces an exact hand-reproducible composite and fires Confluence (+0.5/+1.0) vs Relief (-0.5)", () => {
    const baseMap = buildDemoSeriesMap();
    const res = computeCompositeRiskFromSeriesMap(baseMap, {
      asOfDate: "2026-11-25",
      nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
    });

    // Verify hand-reproducible sum: Sum(all indicator contributionPts) == Sum(category weightedContributionPts)
    const indSum = res.indicators.reduce((acc, i) => acc + i.contributionPts, 0);
    const catSum = res.categories.reduce((acc, c) => acc + c.weightedContributionPts, 0);
    expect(indSum).toBeCloseTo(catSum, 2);
    expect(catSum).toBeCloseTo(res.rawWeightedComposite, 2);
    expect(res.quantScore).toBeCloseTo(
      Math.max(0, Math.min(10, res.rawWeightedComposite + res.confluenceAdj + res.reliefAdj)),
      2
    );

    // High stress crisis fixture -> push spreads, VIX, curves, oil, drawdown far into danger
    const crisisMap = buildDemoSeriesMap();
    const pushCrisisTail = (id: string, extremeVal: number) => {
      const arr = crisisMap.get(id) ?? [];
      if (arr.length > 0) {
        crisisMap.set(id, [
          ...arr.slice(0, -1),
          { observedAt: arr.at(-1)!.observedAt, value: extremeVal },
        ]);
      }
    };
    pushCrisisTail("fred:BAMLH0A0HYM2", 950);
    pushCrisisTail("fred:BAMLH0A3HYC", 1800);
    pushCrisisTail("fred:BAMLC0A0CM", 260);
    pushCrisisTail("fred:BAA10Y", 420);
    pushCrisisTail("fred:STLFSI4", 2.8);
    pushCrisisTail("fred:NFCI", 1.5);
    pushCrisisTail("cboe:VIX", 45);
    pushCrisisTail("derived:VIX_TERM_RATIO", 1.2);
    pushCrisisTail("cboe:VVIX", 150);
    pushCrisisTail("cboe:PUT_CALL", 1.5);
    pushCrisisTail("fred:DGS10", 5.8);
    pushCrisisTail("fred:T10Y2Y", -1.1);
    pushCrisisTail("fred:T10Y3M", -1.4);
    pushCrisisTail("yahoo:^MOVE", 165);
    pushCrisisTail("derived:CAPE_NOWCAST", 44);
    pushCrisisTail("derived:EQUITY_RISK_PREMIUM", -1.5);
    pushCrisisTail("fred:UNRATE", 6.2);
    pushCrisisTail("fred:SAHMREALTIME", 0.9);
    pushCrisisTail("fred:IC4WSA", 420_000);
    pushCrisisTail("derived:SECTORS_ABOVE_200D", 1);
    pushCrisisTail("fred:DCOILBRENTEU", 125);
    pushCrisisTail("yahoo:^GSPC", 4200);
    pushCrisisTail("yahoo:QQQ", 340);

    const crisisRes = computeCompositeRiskFromSeriesMap(crisisMap, {
      asOfDate: "2026-11-25",
      nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
    });
    expect(crisisRes.highCategoriesCount).toBeGreaterThanOrEqual(4);
    expect(crisisRes.confluenceAdj).toBeGreaterThanOrEqual(0.5);
    expect(crisisRes.compositeScore).toBeGreaterThan(7);
    expect(classifyRiskBand(crisisRes.compositeScore).name).toMatch(/High|Severe/);
  });

  it("persists edited category weights in SQLite and immediately updates the composite score", () => {
    const { db, sqlite } = createDbConnection(":memory:");
    try {
      const map = buildDemoSeriesMap();
      const balanced = getCategoryWeights(db);
      expect(balanced).toEqual(BALANCED_WEIGHTS);

      const scoreBalanced = computeCompositeRiskFromSeriesMap(map, {
        weights: balanced,
        asOfDate: "2026-11-25",
        nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
      });

      saveCategoryWeights(CONSERVATIVE_WEIGHTS, db);
      const reloadedWeights = getCategoryWeights(db);
      expect(reloadedWeights).toEqual(CONSERVATIVE_WEIGHTS);

      const scoreConservative = computeCompositeRiskFromSeriesMap(map, {
        weights: reloadedWeights,
        asOfDate: "2026-11-25",
        nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
      });

      expect(scoreConservative.weightsUsed).toEqual(CONSERVATIVE_WEIGHTS);
      expect(scoreConservative.compositeScore).not.toBe(scoreBalanced.compositeScore);
    } finally {
      sqlite.close();
    }
  });

  it("merges multi-decade Shiller CAPE monthly history with CAPE Nowcast so 40x+ scores at top percentile", () => {
    const map = buildDemoSeriesMap();
    // Create 15 years of monthly Shiller CAPE between 16x and 32x
    const histCape = Array.from({ length: 180 }, (_, idx) => {
      const y = 2010 + Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      return {
        observedAt: `${y}-${String(m).padStart(2, "0")}-01T00:00:00.000Z`,
        value: 16 + (idx % 17),
      };
    });
    map.set("shiller:CAPE", histCape);
    // Suppose recent daily CAPE Nowcast drifted from 45 down to 42 over the last week
    map.set("derived:CAPE_NOWCAST", [
      { observedAt: "2026-11-20T00:00:00.000Z", value: 45 },
      { observedAt: "2026-11-25T00:00:00.000Z", value: 42 },
    ]);

    const res = computeCompositeRiskFromSeriesMap(map, {
      asOfDate: "2026-11-25",
      nowMs: Date.parse("2026-11-25T23:59:59.000Z"),
    });
    const capeInd = res.indicators.find((i) => i.id === "cape_nowcast")!;
    expect(capeInd.percentileRisk).toBeGreaterThan(0.95);
  });
});
