import { describe, expect, it } from "vitest";
import { createDbConnection } from "@/db";
import { DEFAULT_ALERT_RULES } from "@/config/alerts";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { loadAlertsDashboardPayload, seedDefaultAlertRulesIfNeeded } from "@/lib/alerts/engine";
import {
  computeExperimentalQuantScore,
  evaluateQuantPromotion,
  saveQuantPromotionDecision,
} from "@/lib/quant/promotion";
import type { QuantModelRunResult } from "@/lib/quant/types";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";

function makeMockRun(
  modelId: string,
  overrides: Partial<QuantModelRunResult> = {}
): QuantModelRunResult {
  return {
    model_id: modelId,
    as_of_date: "2026-11-26",
    computed_at_utc: "2026-11-26T22:00:00.000Z",
    status: "Stress",
    status_reason: "Synthetic stress signal for promotion verification.",
    primary_metric_label: "Signal",
    primary_metric_value: 1.5,
    primary_metric_unit: "σ",
    headline_summary: "Elevated stress signal.",
    secondary_stats: [],
    history: [],
    aux_charts: {},
    evidence: {
      label: "Strong",
      rule_explanation: "Passed strong criteria.",
      metrics: [
        {
          horizon_label: "3m_10pct",
          horizon_display: "10%+ drop in 3 months",
          auc: 0.69,
          auc_ci_low: 0.62,
          auc_ci_high: 0.76,
          brier: 0.145,
          baseline_core_auc: 0.64,
          delta_auc_vs_core: 0.05,
          baseline_core_brier: 0.175,
          blend_brier: 0.158,
          era1_label: "Pre-2010",
          era1_auc: 0.67,
          era2_label: "2010+",
          era2_auc: 0.71,
          sample_obs: 180,
          episode_count: 5,
          stability_passed: true,
          note: "Qualified",
        },
      ],
    },
    diagnostics: {},
    reproducibility: {
      data_window_start: "1990-01-05",
      data_window_end: "2026-11-26",
      sample_count: 2500,
      params: {},
      library_versions: {},
      seed: 42,
      execution_ms: 150,
    },
    ...overrides,
  };
}

describe("Phase 12: Quant Promotion Rules, Score Cap & Optional Quant Alerts", () => {
  it("never alters composite score unless (a) AUC LCB > 0.55, (b) Brier gain >= 0.01, (c) stable 2 eras, and (d) switch ON", () => {
    const runs = new Map<string, QuantModelRunResult>();
    runs.set("gjr-garch", makeMockRun("gjr-garch"));

    // Gate (d) OFF -> adjustment MUST stay strictly 0
    const offEval = evaluateQuantPromotion({
      runsMap: runs,
      allowValidatedQuantSignals: false,
    });
    expect(offEval.eligibleModelIds).toEqual(["gjr-garch"]);
    expect(offEval.activePromotedModelIds).toEqual([]);
    expect(offEval.appliedAdjPts).toBe(0);

    // Gate (d) ON + all (a)-(c) met -> bounded influence capped at ±0.50
    const onEval = evaluateQuantPromotion({
      runsMap: runs,
      allowValidatedQuantSignals: true,
    });
    expect(onEval.activePromotedModelIds).toEqual(["gjr-garch"]);
    expect(onEval.appliedAdjPts).toBeGreaterThan(0);
    expect(Math.abs(onEval.appliedAdjPts)).toBeLessThanOrEqual(0.5);

    // Fail Gate (b): Brier improvement < 0.01 blocks promotion even with switch ON
    const weakBrierRuns = new Map<string, QuantModelRunResult>([
      [
        "lppls",
        makeMockRun("lppls", {
          evidence: {
            label: "Strong",
            rule_explanation: "High AUC but zero Brier gain",
            metrics: [
              {
                horizon_label: "3m_10pct",
                horizon_display: "10%+ drop in 3 months",
                auc: 0.68,
                auc_ci_low: 0.61,
                auc_ci_high: 0.74,
                brier: 0.172,
                baseline_core_auc: 0.64,
                delta_auc_vs_core: 0.04,
                baseline_core_brier: 0.175,
                blend_brier: 0.171, // +0.004 < 0.010 threshold
                era1_label: "Pre-2010",
                era1_auc: 0.66,
                era2_label: "2010+",
                era2_auc: 0.69,
                sample_obs: 180,
                episode_count: 4,
                stability_passed: true,
                note: "Fails Brier gate",
              },
            ],
          },
        }),
      ],
    ]);
    const blockedBrier = evaluateQuantPromotion({
      runsMap: weakBrierRuns,
      allowValidatedQuantSignals: true,
    });
    expect(blockedBrier.eligibleModelIds).toEqual([]);
    expect(blockedBrier.appliedAdjPts).toBe(0);

    // Experimental 0..10 score ignores Weak/No evidence & Informational models
    const mixedRuns = new Map<string, QuantModelRunResult>([
      ["gjr-garch", makeMockRun("gjr-garch", { status: "Stress" })],
      [
        "hurst-dfa",
        makeMockRun("hurst-dfa", {
          status: "Informational",
          evidence: { label: "Strong", rule_explanation: "Informational only", metrics: [] },
        }),
      ],
      [
        "hawkes",
        makeMockRun("hawkes", {
          status: "Normal",
          evidence: { label: "Weak", rule_explanation: "Weak evidence", metrics: [] },
        }),
      ],
    ]);
    expect(computeExperimentalQuantScore(mixedRuns)).toBe(8.8);
  });

  it("caps composite quantSignalAdj strictly at ±0.50 points and persists promotion decision log", () => {
    const map = buildDemoSeriesMap();
    const baseline = computeCompositeRiskFromSeriesMap(map);
    const boosted = computeCompositeRiskFromSeriesMap(map, { quantSignalAdj: 2.5 });
    const lowered = computeCompositeRiskFromSeriesMap(map, { quantSignalAdj: -2.5 });

    expect(baseline.quantSignalAdj).toBe(0);
    expect(boosted.quantSignalAdj).toBe(0.5);
    expect(lowered.quantSignalAdj).toBe(-0.5);
    expect(boosted.compositeScore).toBeLessThanOrEqual(10);
    expect(lowered.compositeScore).toBeGreaterThanOrEqual(0);

    const { db, sqlite } = createDbConnection(":memory:");
    const res = saveQuantPromotionDecision({
      allowValidatedQuantSignals: true,
      runsMap: new Map([["gjr-garch", makeMockRun("gjr-garch")]]),
      db,
    });
    expect(res.settings.allowValidatedQuantSignals).toBe(true);
    expect(res.evaluation.appliedAdjPts).toBeGreaterThan(0);

    // Optional Quant Lab alert rules exist and seed disabled (off by default)
    seedDefaultAlertRulesIfNeeded(db);
    const alerts = loadAlertsDashboardPayload({ db, sqlite });
    const quantRules = alerts.rules.filter((r) => r.code.startsWith("quant_"));
    expect(quantRules.length).toBeGreaterThanOrEqual(3);
    expect(quantRules.every((r) => r.enabled === false)).toBe(true);
    expect(DEFAULT_ALERT_RULES.some((r) => r.code === "quant_lppls_bubble")).toBe(true);
    sqlite.close();
  });
});
