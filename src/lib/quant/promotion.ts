import { desc, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { QUANT_MODEL_DEFINITIONS } from "@/config/quant-models";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import {
  ModelRunResponseSchema,
  type QuantEvidenceLabel,
  type QuantModelRunResult,
  type QuantModelStatus,
} from "@/lib/quant/types";

export const QUANT_PROMOTION_CAP_PTS = 0.5;
const QUANT_PROMOTION_SETTINGS_KEY = "quant:promotion_settings_v1";
const QUANT_PROMOTION_AUDIT_KEY = "quant:promotion_audit_v1";

export interface QuantPromotionSettings {
  allowValidatedQuantSignals: boolean;
  updatedAtUtc: string | null;
}

export interface QuantPromotionDecisionEntry {
  decidedAtUtc: string;
  allowValidatedQuantSignals: boolean;
  eligibleModelIds: string[];
  appliedAdjPts: number;
  note: string;
}

export interface QuantModelPromotionCheck {
  modelId: string;
  order: number;
  name: string;
  informationalOnly: boolean;
  status: QuantModelStatus | "Not evaluated";
  evidenceLabel: QuantEvidenceLabel | "No evidence";
  auc3m: number | null;
  aucCiLow3m: number | null;
  aucPassed: boolean;
  modelBrier3m: number | null;
  coreBrier3m: number | null;
  blendBrier3m: number | null;
  brierImprovement3m: number | null;
  brierPassed: boolean;
  stabilityPassed: boolean;
  era1Label: string;
  era1Auc: number | null;
  era2Label: string;
  era2Auc: number | null;
  eligible: boolean;
  reason: string;
}

export interface QuantPromotionEvaluation {
  experimentalScore10: number | null;
  checks: QuantModelPromotionCheck[];
  eligibleModelIds: string[];
  activePromotedModelIds: string[];
  allowValidatedQuantSignals: boolean;
  appliedAdjPts: number;
  capPts: number;
}

export function loadLatestQuantRunsMap(
  db: BetterSQLite3Database<typeof schema> = getDb()
): Map<string, QuantModelRunResult> {
  const rows = db
    .select()
    .from(schema.quantModelRuns)
    .orderBy(desc(schema.quantModelRuns.computedAtUtc), desc(schema.quantModelRuns.id))
    .all();

  const out = new Map<string, QuantModelRunResult>();
  for (const row of rows) {
    if (out.has(row.modelId)) continue;
    try {
      const parsed = ModelRunResponseSchema.safeParse(JSON.parse(row.resultJson));
      if (parsed.success) {
        out.set(row.modelId, parsed.data);
      }
    } catch {
      // Skip malformed cached JSON rows without crashing callers
    }
  }
  return out;
}

export function getQuantPromotionSettings(
  db: BetterSQLite3Database<typeof schema> = getDb()
): QuantPromotionSettings {
  try {
    const row = db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, QUANT_PROMOTION_SETTINGS_KEY))
      .get();
    if (!row) {
      return { allowValidatedQuantSignals: false, updatedAtUtc: null };
    }
    const parsed = JSON.parse(row.valueJson) as {
      allowValidatedQuantSignals?: unknown;
      updatedAtUtc?: unknown;
    };
    return {
      allowValidatedQuantSignals: Boolean(parsed.allowValidatedQuantSignals === true),
      updatedAtUtc: typeof parsed.updatedAtUtc === "string" ? parsed.updatedAtUtc : row.updatedAt,
    };
  } catch {
    return { allowValidatedQuantSignals: false, updatedAtUtc: null };
  }
}

export function loadQuantPromotionAuditLog(
  db: BetterSQLite3Database<typeof schema> = getDb()
): QuantPromotionDecisionEntry[] {
  try {
    const row = db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, QUANT_PROMOTION_AUDIT_KEY))
      .get();
    if (!row) return [];
    const parsed = JSON.parse(row.valueJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 25) as QuantPromotionDecisionEntry[];
  } catch {
    return [];
  }
}

export function saveQuantPromotionDecision(params: {
  allowValidatedQuantSignals: boolean;
  runsMap?: Map<string, QuantModelRunResult>;
  db?: BetterSQLite3Database<typeof schema>;
}): { settings: QuantPromotionSettings; evaluation: QuantPromotionEvaluation } {
  const db = params.db ?? getDb();
  const runsMap = params.runsMap ?? loadLatestQuantRunsMap(db);
  const nowUtc = new Date().toISOString();

  const nextSettings: QuantPromotionSettings = {
    allowValidatedQuantSignals: params.allowValidatedQuantSignals,
    updatedAtUtc: nowUtc,
  };

  db.insert(schema.settings)
    .values({
      key: QUANT_PROMOTION_SETTINGS_KEY,
      valueJson: JSON.stringify(nextSettings),
      updatedAt: nowUtc,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: JSON.stringify(nextSettings), updatedAt: nowUtc },
    })
    .run();

  const evaluation = evaluateQuantPromotion({
    runsMap,
    allowValidatedQuantSignals: nextSettings.allowValidatedQuantSignals,
  });

  const existingLog = loadQuantPromotionAuditLog(db);
  const entry: QuantPromotionDecisionEntry = {
    decidedAtUtc: nowUtc,
    allowValidatedQuantSignals: nextSettings.allowValidatedQuantSignals,
    eligibleModelIds: evaluation.eligibleModelIds,
    appliedAdjPts: evaluation.appliedAdjPts,
    note: nextSettings.allowValidatedQuantSignals
      ? evaluation.eligibleModelIds.length > 0
        ? `Promotion ON: ${evaluation.eligibleModelIds.length} eligible model(s) applied (${evaluation.appliedAdjPts >= 0 ? "+" : ""}${evaluation.appliedAdjPts.toFixed(2)} pts).`
        : "Promotion ON, but zero models pass all three validation gates (0.00 pts applied)."
      : "Promotion switched OFF: headline composite risk score isolated from all quant models.",
  };

  const nextLog = [entry, ...existingLog].slice(0, 25);
  db.insert(schema.settings)
    .values({
      key: QUANT_PROMOTION_AUDIT_KEY,
      valueJson: JSON.stringify(nextLog),
      updatedAt: nowUtc,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: JSON.stringify(nextLog), updatedAt: nowUtc },
    })
    .run();

  return { settings: nextSettings, evaluation };
}

/**
 * SPEC 2.22: Experimental 0..10 score computed strictly from models with Moderate or Strong evidence.
 * Informational models and Weak/No-evidence models are excluded.
 */
export function computeExperimentalQuantScore(
  runsMap: Map<string, QuantModelRunResult>
): number | null {
  let wSum = 0;
  let scoreSum = 0;

  for (const def of QUANT_MODEL_DEFINITIONS) {
    if (def.informationalOnly) continue;
    const run = runsMap.get(def.id);
    if (!run) continue;
    if (run.evidence.label !== "Moderate" && run.evidence.label !== "Strong") continue;

    let mapped: number | null = null;
    if (run.status === "Stress") mapped = 8.8;
    else if (run.status === "Watch") mapped = 6.5;
    else if (run.status === "Normal") mapped = 2.0;

    if (mapped === null) continue;
    const w = run.evidence.label === "Strong" ? 1.5 : 1.0;
    wSum += w;
    scoreSum += w * mapped;
  }

  if (wSum <= 0) return null;
  return Math.max(0, Math.min(10, Math.round((scoreSum / wSum) * 100) / 100));
}

/**
 * SPEC 2.22 Promotion Rule Evaluator:
 * (a) 3-month 10%-drop walk-forward AUC 90% lower confidence bound > 0.55
 * (b) Adding the signal improves out-of-sample 3-month 10%-drop Brier score by >= 0.01 vs Core alone
 * (c) Positive stability holds in at least two separate eras (stability_passed === true)
 * (d) User explicitly enables 'Allow validated quant signals' in Settings; influence capped at ±0.50 pts.
 */
export function evaluateSingleModelPromotion(
  def: (typeof QUANT_MODEL_DEFINITIONS)[number],
  run: QuantModelRunResult | undefined
): QuantModelPromotionCheck {
  if (def.informationalOnly) {
    return {
      modelId: def.id,
      order: def.order,
      name: def.name,
      informationalOnly: true,
      status: run?.status ?? "Not evaluated",
      evidenceLabel: run?.evidence.label ?? "No evidence",
      auc3m: null,
      aucCiLow3m: null,
      aucPassed: false,
      modelBrier3m: null,
      coreBrier3m: null,
      blendBrier3m: null,
      brierImprovement3m: null,
      brierPassed: false,
      stabilityPassed: false,
      era1Label: "Pre-2010",
      era1Auc: null,
      era2Label: "2010+",
      era2Auc: null,
      eligible: false,
      reason: "Marked Informational only; never eligible for risk-score promotion.",
    };
  }

  if (!run) {
    return {
      modelId: def.id,
      order: def.order,
      name: def.name,
      informationalOnly: false,
      status: "Not evaluated",
      evidenceLabel: "No evidence",
      auc3m: null,
      aucCiLow3m: null,
      aucPassed: false,
      modelBrier3m: null,
      coreBrier3m: null,
      blendBrier3m: null,
      brierImprovement3m: null,
      brierPassed: false,
      stabilityPassed: false,
      era1Label: "Pre-2010",
      era1Auc: null,
      era2Label: "2010+",
      era2Auc: null,
      eligible: false,
      reason: "No cached walk-forward evaluation stored yet.",
    };
  }

  const m3 =
    run.evidence.metrics.find((m) => m.horizon_label === "3m_10pct") ?? run.evidence.metrics[0];
  const auc3m = m3?.auc ?? null;
  const aucCiLow3m = m3?.auc_ci_low ?? null;
  const aucPassed = aucCiLow3m !== null && aucCiLow3m > 0.55;

  const modelBrier3m = m3?.brier ?? null;
  const coreBrier3m = m3?.baseline_core_brier ?? null;
  const blendBrier3m = m3?.blend_brier ?? null;
  const brierImprovement3m =
    coreBrier3m !== null && blendBrier3m !== null
      ? Math.round((coreBrier3m - blendBrier3m) * 10_000) / 10_000
      : null;
  const brierPassed = brierImprovement3m !== null && brierImprovement3m >= 0.01;
  const stabilityPassed = Boolean(m3?.stability_passed);
  const eligible = aucPassed && brierPassed && stabilityPassed;

  const failedParts: string[] = [];
  if (!aucPassed) {
    failedParts.push(
      aucCiLow3m === null
        ? "AUC lower bound unavailable"
        : `AUC lower bound ${aucCiLow3m.toFixed(3)} ≤ 0.55`
    );
  }
  if (!brierPassed) {
    failedParts.push(
      brierImprovement3m === null
        ? "paired Core Brier comparison not cached"
        : `Brier improvement ${brierImprovement3m >= 0 ? "+" : ""}${brierImprovement3m.toFixed(3)} < +0.010`
    );
  }
  if (!stabilityPassed) {
    failedParts.push("two-era stability test did not pass");
  }

  return {
    modelId: def.id,
    order: def.order,
    name: def.name,
    informationalOnly: false,
    status: run.status,
    evidenceLabel: run.evidence.label,
    auc3m,
    aucCiLow3m,
    aucPassed,
    modelBrier3m,
    coreBrier3m,
    blendBrier3m,
    brierImprovement3m,
    brierPassed,
    stabilityPassed,
    era1Label: m3?.era1_label ?? "Era 1",
    era1Auc: m3?.era1_auc ?? null,
    era2Label: m3?.era2_label ?? "Era 2",
    era2Auc: m3?.era2_auc ?? null,
    eligible,
    reason: eligible
      ? "Meets all three promotion gates (AUC lower bound > 0.55, Brier improvement >= 0.01, and two-era stability)."
      : `Blocked: ${failedParts.join("; ")}.`,
  };
}

export function evaluateQuantPromotion(params: {
  runsMap: Map<string, QuantModelRunResult>;
  allowValidatedQuantSignals: boolean;
}): QuantPromotionEvaluation {
  const { runsMap, allowValidatedQuantSignals } = params;
  const checks = QUANT_MODEL_DEFINITIONS.map((def) =>
    evaluateSingleModelPromotion(def, runsMap.get(def.id))
  );
  const eligibleChecks = checks.filter((c) => c.eligible);
  const eligibleModelIds = eligibleChecks.map((c) => c.modelId);
  const experimentalScore10 = computeExperimentalQuantScore(runsMap);

  let appliedAdjPts = 0;
  let activePromotedModelIds: string[] = [];

  if (allowValidatedQuantSignals && eligibleChecks.length > 0) {
    let rawAdj = 0;
    for (const c of eligibleChecks) {
      if (c.status === "Stress") rawAdj += 0.35;
      else if (c.status === "Watch") rawAdj += 0.18;
      else if (c.status === "Normal") rawAdj -= 0.15;
    }
    const meanAdj = rawAdj / Math.max(1, eligibleChecks.length);
    appliedAdjPts =
      Math.round(
        Math.max(-QUANT_PROMOTION_CAP_PTS, Math.min(QUANT_PROMOTION_CAP_PTS, meanAdj * 1.4)) * 100
      ) / 100;
    activePromotedModelIds = eligibleModelIds;
  }

  return {
    experimentalScore10,
    checks,
    eligibleModelIds,
    activePromotedModelIds,
    allowValidatedQuantSignals,
    appliedAdjPts,
    capPts: QUANT_PROMOTION_CAP_PTS,
  };
}
