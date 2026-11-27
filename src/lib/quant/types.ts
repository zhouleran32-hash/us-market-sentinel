import { z } from "zod";

export const ModelStatusSchema = z.enum([
  "Normal",
  "Watch",
  "Stress",
  "Informational",
  "Insufficient data",
]);
export type QuantModelStatus = z.infer<typeof ModelStatusSchema>;

export const EvidenceLabelSchema = z.enum(["No evidence", "Weak", "Moderate", "Strong"]);
export type QuantEvidenceLabel = z.infer<typeof EvidenceLabelSchema>;

export const WalkForwardMetricSchema = z.object({
  horizon_label: z.enum(["3m_10pct", "6m_15pct"]),
  horizon_display: z.string(),
  auc: z.number().nullable().optional(),
  auc_ci_low: z.number().nullable().optional(),
  auc_ci_high: z.number().nullable().optional(),
  brier: z.number().nullable().optional(),
  baseline_core_auc: z.number().nullable().optional(),
  delta_auc_vs_core: z.number().nullable().optional(),
  baseline_core_brier: z.number().nullable().optional(),
  blend_brier: z.number().nullable().optional(),
  era1_label: z.string(),
  era1_auc: z.number().nullable().optional(),
  era2_label: z.string(),
  era2_auc: z.number().nullable().optional(),
  sample_obs: z.number().int(),
  episode_count: z.number().int(),
  stability_passed: z.boolean(),
  note: z.string(),
});
export type WalkForwardMetric = z.infer<typeof WalkForwardMetricSchema>;

export const EvidenceResultSchema = z.object({
  label: EvidenceLabelSchema,
  rule_explanation: z.string(),
  metrics: z.array(WalkForwardMetricSchema),
});
export type QuantEvidenceResult = z.infer<typeof EvidenceResultSchema>;

export const ChartSeriesPointSchema = z.object({
  date: z.string(),
  value: z.number().nullable().optional(),
  secondary: z.number().nullable().optional(),
  lower: z.number().nullable().optional(),
  upper: z.number().nullable().optional(),
  regime: z.string().nullable().optional(),
  signal: z.number().nullable().optional(),
});
export type QuantChartSeriesPoint = z.infer<typeof ChartSeriesPointSchema>;

export const SecondaryStatSchema = z.object({
  label: z.string(),
  value: z.string(),
  hint: z.string().nullable().optional(),
});
export type QuantSecondaryStat = z.infer<typeof SecondaryStatSchema>;

export const ReproducibilityMetadataSchema = z.object({
  data_window_start: z.string(),
  data_window_end: z.string(),
  sample_count: z.number().int(),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  library_versions: z.record(z.string(), z.string()),
  seed: z.number().int(),
  execution_ms: z.number().int(),
});
export type QuantReproducibilityMetadata = z.infer<typeof ReproducibilityMetadataSchema>;

export const ModelRunResponseSchema = z.object({
  model_id: z.string(),
  as_of_date: z.string(),
  computed_at_utc: z.string(),
  status: ModelStatusSchema,
  status_reason: z.string(),
  primary_metric_label: z.string(),
  primary_metric_value: z.number().nullable().optional(),
  primary_metric_unit: z.string(),
  headline_summary: z.string(),
  secondary_stats: z.array(SecondaryStatSchema),
  history: z.array(ChartSeriesPointSchema),
  aux_charts: z.record(z.string(), z.unknown()),
  evidence: EvidenceResultSchema,
  diagnostics: z.record(z.string(), z.unknown()),
  reproducibility: ReproducibilityMetadataSchema,
});
export type QuantModelRunResult = z.infer<typeof ModelRunResponseSchema>;

export const BatchRunResponseSchema = z.object({
  results: z.record(z.string(), ModelRunResponseSchema),
  errors: z.record(z.string(), z.string()),
  computed_at_utc: z.string(),
});
export type QuantBatchRunResult = z.infer<typeof BatchRunResponseSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  service: z.string(),
  python_version: z.string(),
  library_versions: z.record(z.string(), z.string()),
  models_available: z.array(z.string()),
});
export type QuantServiceHealth = z.infer<typeof HealthResponseSchema>;

export interface QuantConsensusSummary {
  totalModels: number;
  evaluatedCount: number;
  stressCount: number;
  watchCount: number;
  normalCount: number;
  infoCount: number;
  insufficientCount: number;
  strongEvidenceCount: number;
  moderateEvidenceCount: number;
  experimentalScore10: number | null;
  promotedModelIds: string[];
  promotionToggleEnabled: boolean;
  promotionAppliedPts: number;
  promotionEligible: boolean;
  promotionNote: string;
  headlineText: string;
}

export interface QuantModelCardView {
  modelId: string;
  order: number;
  name: string;
  shortTag: string;
  plainSummary: string;
  cachedRun: QuantModelRunResult | null;
  availableInService: boolean;
  nextScheduledRunHkt: string;
}
