import katex from "katex";
import { describe, expect, it } from "vitest";
import { QUANT_MODEL_DEFINITIONS } from "@/config/quant-models";
import { createDbConnection } from "@/db";
import { checkQuantServiceHealth } from "@/lib/quant/client";
import { computeQuantConsensus, loadLatestQuantRuns, saveQuantModelRun } from "@/lib/quant/store";
import { ModelRunResponseSchema, type QuantModelRunResult } from "@/lib/quant/types";

function makeSampleRun(overrides: Partial<QuantModelRunResult> = {}): QuantModelRunResult {
  return {
    model_id: "gjr-garch",
    as_of_date: "2026-11-25",
    computed_at_utc: "2026-11-26T12:00:00.000Z",
    status: "Watch",
    status_reason: "Conditional volatility stands at the 82nd percentile.",
    primary_metric_label: "Conditional Volatility",
    primary_metric_value: 21.4,
    primary_metric_unit: "%",
    headline_summary: "Volatility sits in the Watch band.",
    secondary_stats: [{ label: "21-Day Forecast", value: "20.1%", hint: "Annualized" }],
    history: [
      { date: "2026-11-24", value: 20.9 },
      { date: "2026-11-25", value: 21.4 },
    ],
    aux_charts: {},
    evidence: {
      label: "Moderate",
      rule_explanation: "90% CI lower bound exceeds 0.55 across 3 episodes.",
      metrics: [
        {
          horizon_label: "6m_15pct",
          horizon_display: "15%+ drop in 6 months",
          auc: 0.642,
          auc_ci_low: 0.575,
          auc_ci_high: 0.71,
          brier: 0.145,
          baseline_core_auc: 0.61,
          delta_auc_vs_core: 0.032,
          era1_label: "Pre-2010",
          era1_auc: 0.62,
          era2_label: "2010+",
          era2_auc: 0.66,
          sample_obs: 120,
          episode_count: 3,
          stability_passed: true,
          note: "Evaluated cleanly.",
        },
      ],
    },
    diagnostics: { converged: true },
    reproducibility: {
      data_window_start: "1990-01-05",
      data_window_end: "2026-11-25",
      sample_count: 2500,
      params: { forecast_horizon_days: 21 },
      library_versions: { python: "3.12.13", arch: "9.0.0" },
      seed: 42,
      execution_ms: 420,
    },
    ...overrides,
  };
}

describe("Quant Lab unit & SQLite cache invariants", () => {
  it("validates well-formed model payloads and rejects invalid status labels with Zod", () => {
    const valid = makeSampleRun();
    expect(ModelRunResponseSchema.safeParse(valid).success).toBe(true);

    const broken = { ...valid, status: "SecretStatus" };
    expect(ModelRunResponseSchema.safeParse(broken).success).toBe(false);
  });

  it("caches Quant Lab runs in SQLite, returns latest per model, and keeps bounded history", () => {
    const { db, sqlite } = createDbConnection(":memory:");

    for (let i = 0; i < 12; i += 1) {
      saveQuantModelRun(
        makeSampleRun({
          computed_at_utc: `2026-11-${String(10 + i).padStart(2, "0")}T00:00:00.000Z`,
          primary_metric_value: 15 + i,
        }),
        db,
        sqlite
      );
    }

    const countRow = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM quant_model_runs WHERE model_id = ?")
      .get("gjr-garch") as { cnt: number };
    expect(countRow.cnt).toBe(10);

    const latestMap = loadLatestQuantRuns(db);
    expect(latestMap.get("gjr-garch")?.primary_metric_value).toBe(26);
    sqlite.close();
  });

  it("computes Quant Consensus counts across all 10 Core definitions accurately", () => {
    const runs = new Map<string, QuantModelRunResult>();
    runs.set("gjr-garch", makeSampleRun({ model_id: "gjr-garch", status: "Stress" }));
    runs.set(
      "markov-regime",
      makeSampleRun({
        model_id: "markov-regime",
        status: "Stress",
        evidence: { label: "Strong", rule_explanation: "Passed", metrics: [] },
      })
    );
    runs.set("lppls", makeSampleRun({ model_id: "lppls", status: "Watch" }));
    runs.set("hurst-dfa", makeSampleRun({ model_id: "hurst-dfa", status: "Informational" }));
    runs.set("evt-pot", makeSampleRun({ model_id: "evt-pot", status: "Normal" }));

    const consensus = computeQuantConsensus(runs);
    expect(consensus.totalModels).toBe(10);
    expect(consensus.evaluatedCount).toBe(5);
    expect(consensus.stressCount).toBe(2);
    expect(consensus.watchCount).toBe(1);
    expect(consensus.normalCount).toBe(1);
    expect(consensus.infoCount).toBe(1);
    expect(consensus.strongEvidenceCount).toBe(1);
    expect(consensus.promotionEligible).toBe(false);
    expect(consensus.headlineText).toContain("2 of 10 models say Stress");
    expect(QUANT_MODEL_DEFINITIONS).toHaveLength(10);
  });

  it("degrades gracefully when the Python quant service is offline", async () => {
    const probe = await checkQuantServiceHealth("http://127.0.0.1:59999");
    expect(probe.online).toBe(false);
    expect(probe.health).toBeNull();
    expect(probe.error).toBeTruthy();
  });

  it("renders valid KaTeX formulas and pure LaTeX symbol definitions for all 10 models", () => {
    for (const def of QUANT_MODEL_DEFINITIONS) {
      expect(def.equationsLatex.length).toBeGreaterThan(0);
      expect(def.symbolLegend.length).toBeGreaterThan(0);

      for (const eq of def.equationsLatex) {
        const html = katex.renderToString(eq, { displayMode: true, throwOnError: true });
        expect(html).toContain("katex");
      }

      for (const item of def.symbolLegend) {
        // Ensure every symbol uses LaTeX syntax rather than raw Unicode Greek characters or English phrase words
        expect(item.symbol).not.toMatch(/[σλωγναβμξτΔρεζθ²√]/u);
        expect(item.symbol).not.toContain("Surrogate Band");
        const html = katex.renderToString(item.symbol, { displayMode: false, throwOnError: true });
        expect(html).toContain("katex");
      }
    }
  });
});
