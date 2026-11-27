import { describe, expect, it } from "vitest";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import {
  buildAlignedAssetSeries,
  generateRuleTargetSignals,
  runStrategyBacktest,
  simulateSlice,
  STRATEGY_HONESTY_BANNER,
} from "@/lib/strategies/engine";

describe("Phase 12: Strategy Lab vectorized backtest & walk-forward invariants", () => {
  it("enforces strict next-bar execution so day t close signal cannot capture day t return", () => {
    const mockSeries = {
      dates: ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"],
      prices: [100, 110, 99, 108.9],
      dailyTotalReturns: [0, 0.1, -0.1, 0.1],
      cashDailyReturns: [0, 0, 0, 0],
      vix: [15, 15, 15, 15],
      coreRiskScores: [4, 4, 4, 4],
      seriesDescription: "Synthetic next-bar check",
      cashYieldNote: "Zero cash yield",
    };

    // Signal triggers ONLY at close of 2024-01-02 (index 1); therefore day 1 (+10%) MUST be missed
    // and only day 2 (-10%) is held!
    const signals = [false, true, false, false];
    const sim = simulateSlice({
      series: mockSeries,
      targetSignals: signals,
      startIdx: 0,
      endIdx: 4,
      oneWayCostRate: 0,
    });

    // index 1 -> held signals[0]=false (return 0%), index 2 -> held signals[1]=true (return -10%), index 3 -> held signals[2]=false
    expect(sim.equities[1]).toBe(100);
    expect(sim.equities[2]).toBeCloseTo(90, 6);
    expect(sim.equities[3]).toBeCloseTo(90, 6);
  });

  it("charges configurable transaction costs and slippage cleanly against gross return", () => {
    const map = buildDemoHistorySeriesMap();
    const lowCost = runStrategyBacktest(
      { asset: "SPY", ruleId: "sma_50_200", txCostBps: 0, slippageBps: 0 },
      map,
      "DEMO"
    );
    const highCost = runStrategyBacktest(
      { asset: "SPY", ruleId: "sma_50_200", txCostBps: 50, slippageBps: 10 },
      map,
      "DEMO"
    );

    expect(lowCost.fullSampleDefaultMetrics.tradeCount).toBeGreaterThan(2);
    expect(highCost.fullSampleDefaultMetrics.totalReturnPct).toBeLessThan(
      lowCost.fullSampleDefaultMetrics.totalReturnPct
    );
  }, 15_000);

  it("runs all 6 rules including causal Core Risk threshold and flags frequent-trading tax drag", () => {
    const map = buildDemoHistorySeriesMap();
    const resCore = runStrategyBacktest(
      { asset: "SPY", ruleId: "core_risk_threshold", txCostBps: 5, slippageBps: 0 },
      map,
      "DEMO"
    );

    expect(resCore.honestyBanner).toBe(STRATEGY_HONESTY_BANNER);
    expect(resCore.combinationsTestedCount).toBe(16);
    expect(resCore.walkForwardFolds.length).toBeGreaterThanOrEqual(2);
    expect(resCore.allRulesComparison.length).toBe(6);
    expect(resCore.buyHoldOosMetrics.timeInMarketPct).toBe(100);

    const aligned = buildAlignedAssetSeries(map, "QQQ");
    expect(aligned.dates.length).toBeGreaterThan(500);
    const vixSignals = generateRuleTargetSignals(aligned, "vix_spike_buy", 22, 16);
    expect(vixSignals.length).toBe(aligned.dates.length);

    // Frequent tactical switching triggers tax-drag warning clearly when annualized >= 2 trades/yr
    const rapidSeries = {
      dates: Array.from(
        { length: 60 },
        (_, i) => `2025-01-${String((i % 28) + 1).padStart(2, "0")}`
      ),
      prices: Array.from({ length: 60 }, (_, i) => 100 + (i % 2 === 0 ? 1 : -1)),
      dailyTotalReturns: Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.01)),
      cashDailyReturns: Array.from({ length: 60 }, () => 0),
      vix: Array.from({ length: 60 }, () => 20),
      coreRiskScores: Array.from({ length: 60 }, () => 5),
      seriesDescription: "Turnover warning check",
      cashYieldNote: "Zero",
    };
    const rapidSigs = rapidSeries.dates.map((_, i) => i % 2 === 0);
    const rapidSim = simulateSlice({
      series: rapidSeries,
      targetSignals: rapidSigs,
      startIdx: 0,
      endIdx: 60,
      oneWayCostRate: 0.0005,
    });
    expect(rapidSim.metrics.tradeCount).toBeGreaterThan(20);
    expect(rapidSim.metrics.taxDragWarning).toBeTruthy();
  }, 15_000);
});
