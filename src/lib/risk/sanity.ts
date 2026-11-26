import { eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { CompositeRiskResult } from "@/lib/risk/scoring";
import type { NearTermScenarioReport } from "@/lib/scenarios/types";

export interface SanityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface ModelSanityReport {
  checkedAtUtc: string;
  passedAll: boolean;
  failedCount: number;
  checks: SanityCheckItem[];
}

export const SANITY_AUDIT_SETTINGS_KEY = "latest_sanity_audit";

export function evaluateModelSanityRules(input: {
  riskResult?: CompositeRiskResult | null;
  coreScore?: number | null;
  calibration?: CalibrationReport | null;
  nearTerm?: NearTermScenarioReport | null;
  nowIso?: string;
}): ModelSanityReport {
  const checkedAtUtc = input.nowIso ?? new Date().toISOString();
  const checks: SanityCheckItem[] = [];

  // 1. Score range checks: every composite, quant, core, and pillar score stays strictly within [0, 10]
  if (input.riskResult) {
    const outOfBounds: string[] = [];
    const check010 = (name: string, val: number | null | undefined) => {
      if (val === null || val === undefined) return;
      if (!Number.isFinite(val) || val < 0 || val > 10) {
        outOfBounds.push(`${name}=${val}`);
      }
    };
    check010("Composite", input.riskResult.compositeScore);
    check010("Rules-based", input.riskResult.quantScore);
    check010("Core", input.coreScore ?? null);
    for (const cat of input.riskResult.categories) {
      check010(cat.label, cat.score10);
    }
    if (Math.abs(input.riskResult.newsOverlay) > 0.7501) {
      outOfBounds.push(`NewsOverlay=${input.riskResult.newsOverlay}`);
    }
    checks.push({
      id: "score_bounds",
      label: "All risk scores within 0 to 10 (news overlay within ±0.75)",
      passed: outOfBounds.length === 0,
      detail:
        outOfBounds.length === 0
          ? `Verified Composite ${input.riskResult.compositeScore.toFixed(2)}, Rules-based ${input.riskResult.quantScore.toFixed(2)}, and all 9 pillar scores inside [0, 10].`
          : `Out-of-bounds score(s): ${outOfBounds.join(", ")}`,
    });
  }

  // 2 & 3. Calibration matrix monotonicity (across drop sizes per horizon & across horizons per drop size)
  if (input.calibration) {
    const bucket =
      input.calibration.buckets.find((b) => b.bucketId === input.calibration?.currentBucketId) ??
      input.calibration.buckets[0];

    if (bucket) {
      const dropViolations: string[] = [];
      const horizonViolations: string[] = [];
      const horizons = ["1m", "3m", "6m", "12m"] as const;
      const thresholds = [10, 20, 30] as const;

      const getProb = (h: (typeof horizons)[number], th: (typeof thresholds)[number]) =>
        bucket.cells.find((c) => c.horizon === h && c.thresholdPct === th)?.tiltedProbPct ?? null;

      for (const h of horizons) {
        const p10 = getProb(h, 10);
        const p20 = getProb(h, 20);
        const p30 = getProb(h, 30);
        if (p10 !== null && p20 !== null && p20 > p10 + 0.05) {
          dropViolations.push(`${h}: P(>=20%)=${p20.toFixed(1)}% > P(>=10%)=${p10.toFixed(1)}%`);
        }
        if (p20 !== null && p30 !== null && p30 > p20 + 0.05) {
          dropViolations.push(`${h}: P(>=30%)=${p30.toFixed(1)}% > P(>=20%)=${p20.toFixed(1)}%`);
        }
      }

      for (const th of thresholds) {
        for (let idx = 1; idx < horizons.length; idx += 1) {
          const prevH = horizons[idx - 1]!;
          const currH = horizons[idx]!;
          const pPrev = getProb(prevH, th);
          const pCurr = getProb(currH, th);
          if (pPrev !== null && pCurr !== null && pCurr + 0.05 < pPrev) {
            horizonViolations.push(
              `>=${th}%: ${currH} (${pCurr.toFixed(1)}%) < ${prevH} (${pPrev.toFixed(1)}%)`
            );
          }
        }
      }

      checks.push({
        id: "monotonic_drop_threshold",
        label: "Larger drop probability never exceeds smaller drop at the same horizon",
        passed: dropViolations.length === 0,
        detail:
          dropViolations.length === 0
            ? `Verified P(>=10%) >= P(>=20%) >= P(>=30%) across 1M, 3M, 6M, and 12M.`
            : dropViolations.join("; "),
      });

      checks.push({
        id: "monotonic_horizon",
        label: "Longer horizon probability never falls below shorter horizon for same drop",
        passed: horizonViolations.length === 0,
        detail:
          horizonViolations.length === 0
            ? `Verified P(1M) <= P(3M) <= P(6M) <= P(12M) for 10%, 20%, and 30% drop thresholds.`
            : horizonViolations.join("; "),
      });
    }
  }

  // 4. Scenario probabilities sum to 100% and match descending severity
  if (input.nearTerm) {
    const sumPct = input.nearTerm.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);
    const hasNeg = input.nearTerm.scenarios.some((s) => s.probabilityPct < -0.01);
    const sumOk = Math.abs(sumPct - 100) <= 0.25 && !hasNeg;
    checks.push({
      id: "scenario_sum_100",
      label: "Near-term mutually exclusive scenarios sum to 100%",
      passed: sumOk,
      detail: sumOk
        ? `Scenario paths A through E sum to ${sumPct.toFixed(1)}% with all weights non-negative.`
        : `Scenario weights sum to ${sumPct.toFixed(2)}% (expected 100.0%).`,
    });

    const th = input.nearTerm.thresholds;
    const scenarioMonoOk =
      th.reconciledSumCDE + 0.05 >= th.reconciledSumDE &&
      th.reconciledSumDE + 0.05 >= th.reconciledE;
    checks.push({
      id: "scenario_drop_monotonic",
      label: "Near-term scenario cumulative drops stay nested (10%+ >= 20%+ >= 30%+)",
      passed: scenarioMonoOk,
      detail: `Reconciled cumulative odds: >=10% = ${th.reconciledSumCDE.toFixed(1)}%, >=20% = ${th.reconciledSumDE.toFixed(1)}%, >=30% = ${th.reconciledE.toFixed(1)}%.`,
    });
  }

  const failedCount = checks.filter((c) => !c.passed).length;
  return {
    checkedAtUtc,
    passedAll: failedCount === 0,
    failedCount,
    checks,
  };
}

export function saveSanityAuditReport(
  report: ModelSanityReport,
  db: BetterSQLite3Database<typeof schema> = getDb()
): void {
  db.insert(schema.settings)
    .values({
      key: SANITY_AUDIT_SETTINGS_KEY,
      valueJson: JSON.stringify(report),
      updatedAt: report.checkedAtUtc,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: {
        valueJson: JSON.stringify(report),
        updatedAt: report.checkedAtUtc,
      },
    })
    .run();
}

export function loadLatestSanityAuditReport(
  db: BetterSQLite3Database<typeof schema> = getDb()
): ModelSanityReport | null {
  const row = db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, SANITY_AUDIT_SETTINGS_KEY))
    .get();
  if (!row) return null;
  try {
    return JSON.parse(row.valueJson) as ModelSanityReport;
  } catch {
    return null;
  }
}
