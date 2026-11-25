import { z } from "zod";
import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";
import {
  ALLOWED_AFFECTED_INDICES,
  ALLOWED_AFFECTED_SECTORS,
  NEWS_EVENT_TYPES,
  TIME_HORIZON_HALF_LIFE_DAYS,
  type NewsEventType,
  type NewsTimeHorizon,
} from "@/config/news";

const CATEGORY_ID_SET = new Set<string>(RISK_CATEGORY_METAS.map((c) => c.id));
const SECTOR_SET = new Set<string>(ALLOWED_AFFECTED_SECTORS);
const INDEX_SET = new Set<string>(ALLOWED_AFFECTED_INDICES);

export type NewsSourceType = "official" | "sec" | "wire" | "search" | "api";

export interface RawFetchedStory {
  headline: string;
  snippet: string;
  sourceName: string;
  sourceType: NewsSourceType;
  url: string;
  publishedAtUtc: string;
  queryHint?: string;
}

export interface CorroboratingSourceRef {
  sourceName: string;
  url: string;
  publishedAtUtc: string;
}

export interface DeduplicatedStory {
  id: string;
  clusterHash: string;
  contentHash: string;
  headline: string;
  snippet: string;
  sourceName: string;
  sourceType: NewsSourceType;
  url: string;
  publishedAtUtc: string;
  fetchedAtUtc: string;
  corroborationCount: number;
  corroboratingSources: CorroboratingSourceRef[];
  sourceWeight: number;
}

export const KeyNumberSchema = z.object({
  value: z.string().min(1).max(32),
  unit: z.string().max(32).default(""),
});

export const LlmStoryClassificationSchema = z.object({
  id: z.string().min(1),
  event_type: z.enum(NEWS_EVENT_TYPES),
  direction_for_equities: z.number().int().min(-2).max(2),
  severity: z.number().int().min(1).max(5),
  confidence: z.number().min(0).max(1),
  time_horizon: z.enum(
    Object.keys(TIME_HORIZON_HALF_LIFE_DAYS) as [NewsTimeHorizon, ...NewsTimeHorizon[]]
  ),
  is_new_information: z.boolean(),
  categories_touched: z
    .array(z.string())
    .transform((items) => items.filter((id): id is RiskCategoryId => CATEGORY_ID_SET.has(id))),
  affected_tickers: z.array(z.string().max(12)).max(12).default([]),
  affected_sectors: z
    .array(z.string())
    .transform((items) => items.filter((s) => SECTOR_SET.has(s)))
    .default([]),
  affected_indices: z
    .array(z.string())
    .transform((items) => items.filter((s) => INDEX_SET.has(s)))
    .default([]),
  key_numbers: z.array(KeyNumberSchema).max(8).default([]),
  one_sentence_why: z.string().min(4).max(260),
});

export type ValidatedStoryClassification = z.infer<typeof LlmStoryClassificationSchema>;

export interface ScoredNewsStoryView {
  id: string;
  headline: string;
  snippet: string;
  sourceName: string;
  sourceType: NewsSourceType;
  url: string;
  publishedAtUtc: string;
  corroborationCount: number;
  corroboratingSources: CorroboratingSourceRef[];
  sourceWeight: number;
  classifierMode: "gemini" | "anthropic" | "lexicon_fallback";
  eventType: NewsEventType;
  eventLabel: string;
  directionForEquities: number; // -2 .. +2
  severity: number; // 1 .. 5
  confidence: number; // 0 .. 1
  timeHorizon: NewsTimeHorizon;
  isNewInformation: boolean;
  categoriesTouched: RiskCategoryId[];
  affectedTickers: string[];
  affectedSectors: string[];
  affectedIndices: string[];
  keyNumbers: Array<{ value: string; unit: string }>;
  oneSentenceWhy: string;
  decayedRawImpactPts: number;
  compositeContributionPts: number; // strictly capped within [-0.25, +0.25]
  analyzedAtUtc: string;
}

export interface NarrativeZScoreRow {
  eventType: NewsEventType;
  label: string;
  countToday: number;
  avg7dPerDay: number;
  avg30dPerDay: number;
  zScore: number;
  consecutiveElevatedDays: number;
  isRising: boolean;
  isEscalated3Days: boolean;
  mappedCategoryId: RiskCategoryId;
  categoryBoostPts: number;
}

export interface NewsOverlaySummary {
  asOfUtc: string;
  overlayEnabled: boolean;
  rawOverlayPts: number;
  cappedOverlayPts: number; // 0 when disabled; otherwise clamped [-0.75, +0.75]
  categoryAdjustments: Record<RiskCategoryId, number>; // each clamped [-1.5, +1.5]
  activeStoryCount: number;
  elevatedNarrativeCount: number;
  classifierModeSummary: string;
}

export interface BriefingFactsJson {
  asOfDate: string;
  generatedAtUtc: string;
  compositeScore: number;
  quantScore: number;
  newsOverlayPts: number;
  bandName: string;
  change1d: number | null;
  change1w: number | null;
  p10In3mPct: number | null;
  p20In6mPct: number | null;
  p30In12mPct: number | null;
  topNearTermScenario: string;
  topNearTermPct: number | null;
  nearTermBreakdown: Array<{ name: string; probabilityPct: number }>;
  topCategoryMovers: Array<{ category: string; score10: number | null; delta1d: number }>;
  topNewsStories: Array<{
    headline: string;
    source: string;
    eventType: string;
    direction: number;
    severity: number;
    impactPts: number;
  }>;
  escalatedNarratives: Array<{ label: string; zScore: number; days: number }>;
}

export interface DailyBriefingView {
  briefingDate: string;
  kind: string;
  headline: string;
  markdownBody: string;
  generatorMode: "gemini" | "anthropic" | "deterministic_json";
  facts: BriefingFactsJson;
  generatedAtUtc: string;
}

export interface NewsDashboardPayload {
  stories: ScoredNewsStoryView[];
  narratives: NarrativeZScoreRow[];
  overlay: NewsOverlaySummary;
  briefing: DailyBriefingView | null;
  generatedAtUtc: string;
}
