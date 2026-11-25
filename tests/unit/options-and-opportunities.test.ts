import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_USER_RISK_PROFILE } from "@/config/opportunities";
import { createDbConnection } from "@/db";
import { DEMO_EQUITY_FUNDAMENTALS } from "@/lib/opportunities/demo-data";
import { computeUniverseBreadthSnapshot } from "@/lib/opportunities/fundamentals";
import {
  runEquityOpportunityScreener,
  validateThesisAgainstFacts,
} from "@/lib/opportunities/screener";
import {
  deleteLocalHolding,
  effectiveOptionsLevel,
  listLocalHoldings,
  saveUserRiskProfile,
  upsertLocalHolding,
} from "@/lib/opportunities/store";
import { computeBlackScholes, normCdf } from "@/lib/options/black-scholes";
import { buildEstimatedOptionChainSnapshot } from "@/lib/options/chains";
import { computeEmpiricalDailyBeta, evaluatePortfolioAndHedges } from "@/lib/options/hedge";
import { analyzeOptionPayoff, evaluateOptionGuardrails } from "@/lib/options/payoff";
import { buildDefinedRiskOptionIdeas } from "@/lib/options/templates";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

describe("Phase 6: Black-Scholes, Payoff Lab, Defined-Risk Options, Screener & Portfolio", () => {
  it("matches textbook Black-Scholes call/put values and exact put-call parity", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);

    const call = computeBlackScholes("call", {
      spot: 100,
      strike: 100,
      timeYears: 1,
      riskFreeRate: 0.05,
      dividendYield: 0,
      volatility: 0.2,
    });
    const put = computeBlackScholes("put", {
      spot: 100,
      strike: 100,
      timeYears: 1,
      riskFreeRate: 0.05,
      dividendYield: 0,
      volatility: 0.2,
    });

    // Textbook Hull Black-Scholes: C ≈ 10.4506, P ≈ 5.5735
    expect(call.price).toBeCloseTo(10.4506, 3);
    expect(put.price).toBeCloseTo(5.5735, 3);
    expect(call.delta).toBeCloseTo(0.6368, 3);
    expect(put.delta).toBeCloseTo(-0.3632, 3);

    // Put-Call Parity: C - P == S - K * exp(-rT)
    const lhs = call.price - put.price;
    const rhs = 100 - 100 * Math.exp(-0.05 * 1);
    expect(lhs).toBeCloseTo(rhs, 5);
  });

  it("computes exact breakevens, max gain, max loss, and scenario payoff cleanly offline", () => {
    const phase4 = getPhase4CachedBundle();
    const res = analyzeOptionPayoff({
      symbol: "SPY",
      spotPrice: 590,
      riskFreeRatePct: 4.3,
      dividendYieldPct: 1.3,
      underlyingShares: 0,
      legs: [
        {
          id: "l1",
          optionType: "call",
          side: "long",
          strike: 585,
          premium: 13.0,
          contracts: 1,
          dte: 45,
          ivPct: 17.5,
        },
        {
          id: "l2",
          optionType: "call",
          side: "short",
          strike: 615,
          premium: 3.0,
          contracts: 1,
          dte: 45,
          ivPct: 16.5,
        },
      ],
      scenarios: phase4.nearTerm.scenarios.map((s) => ({
        id: s.id,
        title: s.name,
        probability: s.probabilityPct / 100,
        spxReturnMinPct: s.spxReturnRangePct[0],
        spxReturnMaxPct: s.spxReturnRangePct[1],
        betaAdjustment: 1.0,
      })),
    });

    // Net debit = (13 - 3) * 100 = $1000, width = $3000 -> Max Gain = +$2000, Max Loss = -$1000, BE = $595.00
    expect(res.guardrails.isDefinedRisk).toBe(true);
    expect(res.guardrails.requiredPermissionLevel).toBe(1);
    expect(res.netCostUsd).toBe(1000);
    expect(res.maxLossUsd).toBe(-1000);
    expect(res.maxGainUsd).toBe(2000);
    expect(res.breakevens).toEqual([595]);
    expect(res.probabilityOfProfitPct).toBeGreaterThan(25);
    expect(res.probabilityOfProfitPct).toBeLessThan(70);
    expect(res.scenarioPayoffs.length).toBe(5);
    expect(res.expectedScenarioPayoffUsd).not.toBeNull();
    expect(res.curve.length).toBeGreaterThan(40);
  });

  it("enforces defined-risk option guardrails: blocks naked short calls, 0DTE, Level 2 for Level 1 users, and uncovered covered calls", () => {
    // 1. Naked short call blocked
    const nakedCall = evaluateOptionGuardrails(
      [
        {
          id: "n1",
          optionType: "call",
          side: "short",
          strike: 610,
          premium: 3.5,
          contracts: 1,
          dte: 45,
          ivPct: 18,
        },
      ],
      0
    );
    expect(nakedCall.isDefinedRisk).toBe(false);
    expect(nakedCall.requiredPermissionLevel).toBe("blocked");
    expect(nakedCall.hasUncoveredShortCalls).toBe(true);

    // 2. 0DTE blocked
    const zeroDte = evaluateOptionGuardrails(
      [
        {
          id: "z1",
          optionType: "call",
          side: "long",
          strike: 590,
          premium: 2.0,
          contracts: 1,
          dte: 1,
          ivPct: 20,
        },
      ],
      0
    );
    expect(zeroDte.isDefinedRisk).toBe(false);
    expect(zeroDte.hasZeroDte).toBe(true);

    // 3. Template builder respects permission Level 1 vs Level 2 and >=100 shares rule
    const phase4 = getPhase4CachedBundle();
    const chain = buildEstimatedOptionChainSnapshot({
      symbol: "MSFT",
      spotPrice: 425,
      dte: 45,
      atmIvPct: 24,
    });

    const lvl1NoShares = buildDefinedRiskOptionIdeas({
      chain,
      compositeScore: 4.5,
      effectivePermissionLevel: 1,
      sharesHeldLocally: 50, // < 100 shares!
      maxRiskPerTradeUsd: 800,
      betaVsSpy: 0.94,
      riskFreeRatePct: 4.3,
      scenarios: phase4.nearTerm.scenarios,
    });

    expect(
      lvl1NoShares.some((i) => i.strategyType === "Covered Call" || i.strategyType === "Collar")
    ).toBe(false);
    expect(lvl1NoShares.every((i) => i.requiredLevel === 1)).toBe(true);
    expect(lvl1NoShares.every((i) => i.maxLossUsd < 0)).toBe(true);

    const lvl2With100Shares = buildDefinedRiskOptionIdeas({
      chain,
      compositeScore: 4.5,
      effectivePermissionLevel: 2,
      sharesHeldLocally: 100,
      maxRiskPerTradeUsd: 800,
      betaVsSpy: 0.94,
      riskFreeRatePct: 4.3,
      scenarios: phase4.nearTerm.scenarios,
    });

    expect(lvl2With100Shares.some((i) => i.strategyType === "Covered Call")).toBe(true);
    expect(lvl2With100Shares.some((i) => i.requiredLevel === 2)).toBe(true);
    expect(lvl2With100Shares.every((i) => i.dte >= 14 && i.maxLossUsd < 0)).toBe(true);
  });

  it("switches Equity Opportunity Screener to Defensive Regime & enforces thesis facts JSON rule", async () => {
    const breadth = computeUniverseBreadthSnapshot(DEMO_EQUITY_FUNDAMENTALS);
    expect(breadth.sampleSize).toBeGreaterThan(5);
    expect(breadth.pctAbove200Dma).not.toBeNull();

    // Calm regime favors growth/trend and emits top picks + fragility flags
    const calm = await runEquityOpportunityScreener({
      fundamentals: DEMO_EQUITY_FUNDAMENTALS,
      watchlistTickers: DEFAULT_USER_RISK_PROFILE.watchlistTickers,
      compositeRiskScore: 3.1,
      profile: DEFAULT_USER_RISK_PROFILE,
      newsPayload: null,
      treasury3mYieldPct: 4.5,
    });
    expect(calm.regime).toBe("constructive");
    expect(calm.isDefensiveRegime).toBe(false);
    expect(calm.topOpportunities.length).toBeGreaterThan(0);
    expect(calm.crowdedOrFragile.some((c) => c.ticker === "PLTR")).toBe(true);
    for (const card of calm.topOpportunities) {
      expect(card.thesisText).toContain("This could be wrong if");
      expect(card.suggestedPositionUsd).toBeGreaterThan(0);
    }

    // Simulated High/Severe risk (>= 7.5) empties long equity picks with defensive message
    const highRisk = await runEquityOpportunityScreener({
      fundamentals: DEMO_EQUITY_FUNDAMENTALS,
      watchlistTickers: DEFAULT_USER_RISK_PROFILE.watchlistTickers,
      compositeRiskScore: 8.2,
      profile: DEFAULT_USER_RISK_PROFILE,
      newsPayload: null,
      treasury3mYieldPct: 4.5,
    });
    expect(highRisk.regime).toBe("defensive");
    expect(highRisk.isDefensiveRegime).toBe(true);
    expect(highRisk.topOpportunities).toEqual([]);
    expect(highRisk.noGoodOpportunitiesMessage).toMatch(
      /No good long equity opportunities right now/i
    );

    // Prompt 3 hallucinated-number guard catches invented percentages
    const facts = { ticker: "MSFT", price: 424.5, forwardPe: 29.4 };
    expect(
      validateThesisAgainstFacts(
        "MSFT trades at $424.5 with 29.4x forward P/E. This could be wrong if growth slows.",
        facts
      )
    ).toBe(true);
    expect(
      validateThesisAgainstFacts(
        "MSFT trades at $424.5 and will rally 42.7% next quarter. This could be wrong if growth slows.",
        facts
      )
    ).toBe(false);
  });

  it("persists local SQLite holdings, computes empirical beta & stress losses, and designs budgeted SPY put spread", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-mon-p6-"));
    const dbPath = path.join(tmpDir, "test.db");
    const { db, sqlite } = createDbConnection(dbPath);

    try {
      // Level 2 cannot activate unless confirmed
      const unconfirmed = saveUserRiskProfile(
        { optionsPermissionLevel: 2, optionsLevel2Confirmed: false },
        db
      );
      expect(effectiveOptionsLevel(unconfirmed)).toBe(1);

      const confirmed = saveUserRiskProfile(
        {
          portfolioSizeUsd: 100_000,
          riskCapitalUsd: 50_000,
          optionsPermissionLevel: 2,
          optionsLevel2Confirmed: true,
          hedgeBudgetPct: 2.0,
        },
        db
      );
      expect(effectiveOptionsLevel(confirmed)).toBe(2);

      // Holdings CRUD
      const msft = upsertLocalHolding(
        { ticker: "MSFT", shares: 100, costBasis: 390, sector: "Technology" },
        db
      );
      upsertLocalHolding({ ticker: "NVDA", shares: 200, costBasis: 110, sector: "Technology" }, db);
      expect(listLocalHoldings(db).length).toBe(2);

      // Empirical beta check with perfect 1.5x correlated daily series
      const spySeries = Array.from({ length: 80 }, (_, i) => ({
        observedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
        value: 500 * Math.pow(1 + (i % 2 === 0 ? 0.008 : -0.005), i % 7),
      }));
      const assetSeries = spySeries.map((p) => ({
        observedAt: p.observedAt,
        value: 100 + (p.value - 500) * 0.3, // scaled move
      }));
      const emp = computeEmpiricalDailyBeta(assetSeries, spySeries);
      expect(emp).not.toBeNull();
      expect(emp!.beta).toBeGreaterThan(0.5);

      const phase4 = getPhase4CachedBundle();
      const quotesMap = new Map(
        DEMO_EQUITY_FUNDAMENTALS.map((f) => [
          f.ticker,
          {
            price: f.price,
            beta: f.beta,
            sector: f.sector,
            sourceName: f.sourceName,
            asOfDate: f.asOfDate,
          },
        ])
      );
      const hedgeChain = buildEstimatedOptionChainSnapshot({
        symbol: "SPY",
        spotPrice: 594.2,
        dte: 120,
        atmIvPct: 18,
      });

      const stress = evaluatePortfolioAndHedges({
        holdings: listLocalHoldings(db),
        quotesByTicker: quotesMap,
        profile: confirmed,
        scenarios: phase4.nearTerm.scenarios,
        hedgeChain,
        riskFreeRatePct: 4.3,
      });

      expect(stress.totalMarketValueUsd).toBeGreaterThan(60_000);
      expect(stress.portfolioBetaVsSpy).toBeGreaterThan(1.0);
      expect(stress.drawdownShocks.map((d) => d.spxMovePct)).toEqual([-10, -20, -30]);
      expect(stress.drawdownShocks[1]!.estimatedDollarPnl).toBeLessThan(0);
      expect(stress.putSpreadProposal).not.toBeNull();
      expect(stress.putSpreadProposal!.dte).toBeGreaterThanOrEqual(90);
      expect(stress.putSpreadProposal!.dte).toBeLessThanOrEqual(180);
      expect(stress.putSpreadProposal!.crashPayoffMinus20PctUsd).toBeGreaterThan(0);
      expect(stress.nonOptionAlternatives.length).toBeGreaterThanOrEqual(3);

      expect(deleteLocalHolding(msft.id, db)).toBe(true);
      expect(listLocalHoldings(db).length).toBe(1);
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
