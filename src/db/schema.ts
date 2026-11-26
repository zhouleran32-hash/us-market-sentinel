import { integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Key-value settings persisted locally in SQLite (weights, timezone, watchlist, manual inputs).
 */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Metadata for every ingested or derived macro/market series.
 */
export const series = sqliteTable("series", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  externalId: text("external_id").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  frequency: text("frequency").notNull(),
  sourceName: text("source_name").notNull(),
  sourceUrl: text("source_url").notNull(),
  isDelayed: integer("is_delayed", { mode: "boolean" }).notNull().default(false),
  lastVerifiedAt: text("last_verified_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Idempotent time-series points keyed by (seriesId, observedAt).
 * Running ingestion twice updates existing dates cleanly and never duplicates rows.
 */
export const seriesPoints = sqliteTable(
  "series_points",
  {
    seriesId: text("series_id")
      .notNull()
      .references(() => series.id, { onDelete: "cascade" }),
    observedAt: text("observed_at").notNull(),
    value: real("value").notNull(),
    rawUnit: text("raw_unit").notNull(),
    fetchedAt: text("fetched_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.seriesId, table.observedAt] })]
);

/**
 * Archived external payloads (sanitized of any secret keys) for parser debugging.
 */
export const rawResponses = sqliteTable("raw_responses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  provider: text("provider").notNull(),
  endpoint: text("endpoint").notNull(),
  seriesId: text("series_id"),
  statusCode: integer("status_code"),
  fetchedAt: text("fetched_at").notNull(),
  payloadText: text("payload_text"),
  errorMessage: text("error_message"),
});

/**
 * Per-provider health, failure counters, and circuit breaker status shown on /health.
 */
export const providerHealth = sqliteTable("provider_health", {
  provider: text("provider").primaryKey(),
  status: text("status").notNull(),
  lastAttemptAt: text("last_attempt_at"),
  lastSuccessAt: text("last_success_at"),
  lastFailureAt: text("last_failure_at"),
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  circuitOpenUntil: text("circuit_open_until"),
  lastLatencyMs: integer("last_latency_ms"),
  lastVerifiedDate: text("last_verified_date"),
  detailsJson: text("details_json"),
});

export type SettingRow = typeof settings.$inferSelect;
export type SeriesRow = typeof series.$inferSelect;
export type SeriesPointRow = typeof seriesPoints.$inferSelect;
export type RawResponseRow = typeof rawResponses.$inferSelect;
export type ProviderHealthRow = typeof providerHealth.$inferSelect;

/**
 * Daily & latest computed composite risk snapshots (Phase 2+).
 * Keyed by YYYY-MM-DD observation date for idempotent upserts and fast deltas.
 */
export const snapshots = sqliteTable("snapshots", {
  asOfDate: text("as_of_date").primaryKey(),
  capturedAtUtc: text("captured_at_utc").notNull(),
  quantScore: real("quant_score").notNull(),
  newsOverlay: real("news_overlay").notNull().default(0),
  compositeScore: real("composite_score").notNull(),
  band: text("band").notNull(),
  confluenceAdj: real("confluence_adj").notNull().default(0),
  reliefAdj: real("relief_adj").notNull().default(0),
  categoryScoresJson: text("category_scores_json").notNull(),
  indicatorDetailsJson: text("indicator_details_json").notNull(),
  weightsJson: text("weights_json").notNull(),
  dataSnapshotHash: text("data_snapshot_hash"),
  codeVersion: text("code_version"),
});

export type SnapshotRow = typeof snapshots.$inferSelect;

/**
 * Automatically detected >=15% S&P 500 drawdown episodes (1950+ daily, plus key pre-1950 Shiller bears).
 * Cause notes may be edited by the user; isNoteEdited preserves custom notes across re-detection.
 */
export const crashEpisodes = sqliteTable("crash_episodes", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  sourceBasis: text("source_basis").notNull(), // "spx_daily" | "shiller_monthly"
  peakDate: text("peak_date").notNull(),
  troughDate: text("trough_date").notNull(),
  recoveryDate: text("recovery_date"),
  peakPrice: real("peak_price").notNull(),
  troughPrice: real("trough_price").notNull(),
  depthPct: real("depth_pct").notNull(),
  daysDown: integer("days_down").notNull(),
  daysToRecovery: integer("days_to_recovery"),
  peakVectorJson: text("peak_vector_json").notNull(),
  troughVectorJson: text("trough_vector_json").notNull(),
  causeNote: text("cause_note").notNull(),
  isNoteEdited: integer("is_note_edited", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Precomputed Core calibration, empirical drawdown probability buckets, ROC/AUC, and analogs cache.
 */
export const calibrationCache = sqliteTable("calibration_cache", {
  id: text("id").primaryKey(),
  asOfDate: text("as_of_date").notNull(),
  computedAtUtc: text("computed_at_utc").notNull(),
  payloadJson: text("payload_json").notNull(),
});

export const scenarioSnapshots = sqliteTable(
  "scenario_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    asOfDate: text("as_of_date").notNull(),
    computedAtUtc: text("computed_at_utc").notNull(),
    compositeScore: real("composite_score").notNull(),
    nearGrindHigher: real("near_grind_higher").notNull(),
    nearChoppyRange: real("near_choppy_range").notNull(),
    nearHealthyCorrection: real("near_healthy_correction").notNull(),
    nearBearLeg: real("near_bear_leg").notNull(),
    nearCrash: real("near_crash").notNull(),
    mediumProbabilitiesJson: text("medium_probabilities_json").notNull(),
    payloadJson: text("payload_json").notNull(),
  },
  (table) => [uniqueIndex("idx_scenario_snapshots_date").on(table.asOfDate)]
);

/**
 * Deduplicated news stories (headline + short snippet + URL only; never full articles).
 */
export const newsStories = sqliteTable("news_stories", {
  id: text("id").primaryKey(),
  clusterHash: text("cluster_hash").notNull(),
  contentHash: text("content_hash").notNull(),
  headline: text("headline").notNull(),
  snippet: text("snippet").notNull(),
  sourceName: text("source_name").notNull(),
  sourceType: text("source_type").notNull(),
  url: text("url").notNull(),
  publishedAtUtc: text("published_at_utc").notNull(),
  fetchedAtUtc: text("fetched_at_utc").notNull(),
  corroborationCount: integer("corroboration_count").notNull().default(1),
  corroboratingSourcesJson: text("corroborating_sources_json").notNull(),
  sourceWeight: real("source_weight").notNull().default(1),
});

/**
 * Validated LLM or keyword-lexicon classification & bounded impact per news story.
 */
export const newsAnalysis = sqliteTable("news_analysis", {
  storyId: text("story_id")
    .primaryKey()
    .references(() => newsStories.id, { onDelete: "cascade" }),
  contentHash: text("content_hash").notNull(),
  classifierMode: text("classifier_mode").notNull(),
  eventType: text("event_type").notNull(),
  directionForEquities: integer("direction_for_equities").notNull(),
  severity: integer("severity").notNull(),
  confidence: real("confidence").notNull(),
  timeHorizon: text("time_horizon").notNull(),
  isNewInformation: integer("is_new_information", { mode: "boolean" }).notNull(),
  categoriesTouchedJson: text("categories_touched_json").notNull(),
  affectedTickersJson: text("affected_tickers_json").notNull(),
  affectedSectorsJson: text("affected_sectors_json").notNull(),
  affectedIndicesJson: text("affected_indices_json").notNull(),
  keyNumbersJson: text("key_numbers_json").notNull(),
  oneSentenceWhy: text("one_sentence_why").notNull(),
  rawImpactPts: real("raw_impact_pts").notNull(),
  cappedImpactPts: real("capped_impact_pts").notNull(),
  analyzedAtUtc: text("analyzed_at_utc").notNull(),
});

/**
 * Persisted daily briefings written exclusively from verified JSON facts.
 */
export const dailyBriefings = sqliteTable(
  "daily_briefings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    briefingDate: text("briefing_date").notNull(),
    kind: text("kind").notNull(),
    headline: text("headline").notNull(),
    markdownBody: text("markdown_body").notNull(),
    generatorMode: text("generator_mode").notNull(),
    factsJson: text("facts_json").notNull(),
    generatedAtUtc: text("generated_at_utc").notNull(),
  },
  (table) => [uniqueIndex("idx_daily_briefings_date_kind").on(table.briefingDate, table.kind)]
);

/**
 * Audit log of every LLM API invocation (SPEC 2.13 observability + daily call cap).
 */
export const llmCalls = sqliteTable("llm_calls", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  calledAtUtc: text("called_at_utc").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  purpose: text("purpose").notNull(),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  estimatedCostUsd: real("estimated_cost_usd").notNull().default(0),
  validationStatus: text("validation_status").notNull(),
  errorMessage: text("error_message"),
});

export const holdings = sqliteTable("holdings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull(),
  shares: real("shares").notNull(),
  costBasis: real("cost_basis").notNull(),
  sector: text("sector"),
  note: text("note"),
  updatedAt: text("updated_at").notNull(),
});

export const equityFundamentals = sqliteTable("equity_fundamentals", {
  ticker: text("ticker").primaryKey(),
  name: text("name").notNull(),
  sector: text("sector").notNull().default("Unknown"),
  price: real("price"),
  trailingPe: real("trailing_pe"),
  forwardPe: real("forward_pe"),
  evEbitda: real("ev_ebitda"),
  pegRatio: real("peg_ratio"),
  fcfYieldPct: real("fcf_yield_pct"),
  operatingMarginPct: real("operating_margin_pct"),
  roePct: real("roe_pct"),
  debtToEbitda: real("debt_to_ebitda"),
  revenueGrowthPct: real("revenue_growth_pct"),
  nextEarningsDate: text("next_earnings_date"),
  beta: real("beta"),
  marketCap: real("market_cap"),
  atr14: real("atr14"),
  sma50: real("sma50"),
  sma200: real("sma200"),
  high52w: real("high52w"),
  low52w: real("low52w"),
  ret12mPct: real("ret12m_pct"),
  ret1mPct: real("ret1m_pct"),
  realizedVol20dPct: real("realized_vol_20d_pct"),
  maxDrawdown1yPct: real("max_drawdown_1y_pct"),
  sourceName: text("source_name").notNull(),
  sourceUrl: text("source_url"),
  asOfDate: text("as_of_date").notNull(),
  fetchedAtUtc: text("fetched_at_utc").notNull(),
});

export const ivHistory = sqliteTable(
  "iv_history",
  {
    symbol: text("symbol").notNull(),
    asOfDate: text("as_of_date").notNull(),
    spotPrice: real("spot_price").notNull(),
    atmIvPct: real("atm_iv_pct").notNull(),
    vixLevel: real("vix_level"),
    sourceName: text("source_name").notNull(),
    fetchedAtUtc: text("fetched_at_utc").notNull(),
  },
  (table) => [uniqueIndex("iv_history_symbol_date_idx").on(table.symbol, table.asOfDate)]
);

export const alertRules = sqliteTable("alert_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  label: text("label").notNull(),
  metricKey: text("metric_key").notNull(),
  operator: text("operator").notNull(),
  threshold: real("threshold").notNull(),
  unit: text("unit").notNull(),
  cooldownMinutes: integer("cooldown_minutes").notNull().default(720),
  severity: text("severity").notNull().default("warning"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  channelsJson: text("channels_json").notNull(),
  lastTriggeredUtc: text("last_triggered_utc"),
  updatedAt: text("updated_at").notNull(),
});

export const alertEvents = sqliteTable("alert_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ruleCode: text("rule_code").notNull(),
  ruleLabel: text("rule_label").notNull(),
  severity: text("severity").notNull(),
  metricValue: real("metric_value"),
  thresholdValue: real("threshold_value"),
  summary: text("summary").notNull(),
  channelsJson: text("channels_json").notNull(),
  deliveryStatusJson: text("delivery_status_json").notNull(),
  isTest: integer("is_test", { mode: "boolean" }).notNull().default(false),
  triggeredAtUtc: text("triggered_at_utc").notNull(),
  acknowledgedAtUtc: text("acknowledged_at_utc"),
});

export const predictionLog = sqliteTable("prediction_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  asOfDate: text("as_of_date").notNull().unique(),
  loggedAtUtc: text("logged_at_utc").notNull(),
  compositeScore: real("composite_score").notNull(),
  quantScore: real("quant_score").notNull(),
  spxLevel: real("spx_level").notNull(),
  qqqLevel: real("qqq_level"),
  p10_1m: real("p10_1m").notNull(),
  p10_3m: real("p10_3m").notNull(),
  p20_3m: real("p20_3m").notNull(),
  p10_6m: real("p10_6m").notNull(),
  p20_12m: real("p20_12m").notNull(),
  scenarioProbabilitiesJson: text("scenario_probabilities_json").notNull(),
  status: text("status").notNull().default("pending"),
  resolvedAtUtc: text("resolved_at_utc"),
  outcome1mReturnPct: real("outcome_1m_return_pct"),
  outcome1mMaxDdPct: real("outcome_1m_max_dd_pct"),
  hit10_1m: integer("hit10_1m", { mode: "boolean" }),
  outcome3mReturnPct: real("outcome_3m_return_pct"),
  outcome3mMaxDdPct: real("outcome_3m_max_dd_pct"),
  hit10_3m: integer("hit10_3m", { mode: "boolean" }),
  hit20_3m: integer("hit20_3m", { mode: "boolean" }),
  outcome6mReturnPct: real("outcome_6m_return_pct"),
  outcome6mMaxDdPct: real("outcome_6m_max_dd_pct"),
  hit10_6m: integer("hit10_6m", { mode: "boolean" }),
  outcome12mReturnPct: real("outcome_12m_return_pct"),
  outcome12mMaxDdPct: real("outcome_12m_max_dd_pct"),
  hit20_12m: integer("hit20_12m", { mode: "boolean" }),
});

export const userPredictions = sqliteTable("user_predictions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAtUtc: text("created_at_utc").notNull(),
  asOfDate: text("as_of_date").notNull(),
  horizonDays: integer("horizon_days").notNull(),
  callType: text("call_type").notNull(),
  predictedProbPct: real("predicted_prob_pct").notNull(),
  spxAtEntry: real("spx_at_entry").notNull(),
  thesisNote: text("thesis_note").notNull(),
  status: text("status").notNull().default("pending"),
  realizedReturnPct: real("realized_return_pct"),
  realizedMaxDdPct: real("realized_max_dd_pct"),
  outcomeHit: integer("outcome_hit", { mode: "boolean" }),
  brierScore: real("brier_score"),
  resolvedAtUtc: text("resolved_at_utc"),
});

export const calendarEvents = sqliteTable("calendar_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  eventDate: text("event_date").notNull(),
  eventTimeHkt: text("event_time_hkt").notNull().default("20:30"),
  category: text("category").notNull().default("custom"),
  ticker: text("ticker"),
  impactLevel: text("impact_level").notNull().default("medium"),
  note: text("note"),
  createdAtUtc: text("created_at_utc").notNull(),
});

export const quantModelRuns = sqliteTable("quant_model_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  modelId: text("model_id").notNull(),
  asOfDate: text("as_of_date").notNull(),
  computedAtUtc: text("computed_at_utc").notNull(),
  status: text("status").notNull(),
  evidenceLabel: text("evidence_label").notNull(),
  primaryValue: real("primary_value"),
  primaryUnit: text("primary_unit").notNull().default(""),
  paramsJson: text("params_json").notNull(),
  resultJson: text("result_json").notNull(),
  reproducibilityJson: text("reproducibility_json").notNull(),
  durationMs: integer("duration_ms").notNull().default(0),
});

export type CrashEpisodeRow = typeof crashEpisodes.$inferSelect;
export type CalibrationCacheRow = typeof calibrationCache.$inferSelect;
export type ScenarioSnapshotRow = typeof scenarioSnapshots.$inferSelect;
export type NewsStoryRow = typeof newsStories.$inferSelect;
export type NewsAnalysisRow = typeof newsAnalysis.$inferSelect;
export type DailyBriefingRow = typeof dailyBriefings.$inferSelect;
export type LlmCallRow = typeof llmCalls.$inferSelect;
export type HoldingRow = typeof holdings.$inferSelect;
export type EquityFundamentalRow = typeof equityFundamentals.$inferSelect;
export type IvHistoryRow = typeof ivHistory.$inferSelect;
export type AlertRuleRow = typeof alertRules.$inferSelect;
export type AlertEventRow = typeof alertEvents.$inferSelect;
export type PredictionLogRow = typeof predictionLog.$inferSelect;
export type UserPredictionRow = typeof userPredictions.$inferSelect;
export type CalendarEventRow = typeof calendarEvents.$inferSelect;
export type QuantModelRunRow = typeof quantModelRuns.$inferSelect;
