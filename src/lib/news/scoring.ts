import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";
import {
  EVENT_TO_DEFAULT_CATEGORIES,
  EVENT_TYPE_LABELS,
  NEWS_CATEGORY_IMPACT_SCALE,
  NEWS_EVENT_TYPES,
  NEWS_MAX_CATEGORY_PTS,
  NEWS_MAX_SINGLE_STORY_PTS,
  NEWS_MAX_TOTAL_OVERLAY_PTS,
  NEWS_OVERLAY_IMPACT_SCALE,
  TIME_HORIZON_HALF_LIFE_DAYS,
  type NewsEventType,
} from "@/config/news";
import type {
  DeduplicatedStory,
  NarrativeZScoreRow,
  NewsOverlaySummary,
  ScoredNewsStoryView,
  ValidatedStoryClassification,
} from "@/lib/news/types";

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export interface AnalyzedStoryInput {
  story: DeduplicatedStory;
  classification: ValidatedStoryClassification;
  classifierMode: "gemini" | "anthropic" | "lexicon_fallback";
  analyzedAtUtc: string;
}

/**
 * Exact SPEC.md 2.8 story scoring:
 * impact = -direction * (severity / 5) * confidence * novelty * source_weight * corroboration_factor
 * scaled and decayed by time_horizon half-life, with single-story composite impact strictly capped at ±0.25.
 */
export function scoreSingleAnalyzedStory(
  item: AnalyzedStoryInput,
  nowMs = Date.now()
): {
  decayedRawImpactPts: number;
  compositeContributionPts: number;
} {
  const { story, classification } = item;
  const noveltyFactor = classification.is_new_information ? 1.0 : 0.35;
  const corroborationFactor = clamp(
    1.0 + 0.25 * Math.min(2, story.corroborationCount - 1),
    1.0,
    1.5
  );

  const rawImpact =
    -classification.direction_for_equities *
    (classification.severity / 5) *
    classification.confidence *
    noveltyFactor *
    story.sourceWeight *
    corroborationFactor;

  const pubMs = Date.parse(story.publishedAtUtc) || nowMs;
  const ageDays = Math.max(0, (nowMs - pubMs) / 86_400_000);
  const halfLifeDays = TIME_HORIZON_HALF_LIFE_DAYS[classification.time_horizon] ?? 3;
  const decayFactor = Math.pow(0.5, ageDays / Math.max(0.5, halfLifeDays));

  const decayedRaw = round3(rawImpact * decayFactor);
  const cappedComposite = round3(
    clamp(
      decayedRaw * NEWS_OVERLAY_IMPACT_SCALE,
      -NEWS_MAX_SINGLE_STORY_PTS,
      NEWS_MAX_SINGLE_STORY_PTS
    )
  );

  return {
    decayedRawImpactPts: decayedRaw,
    compositeContributionPts: cappedComposite,
  };
}

/**
 * Computes 7-day vs 30-day narrative volume Z-scores across all 16 event types
 * and detects sustained 3+ day rising spikes (z > 2.0) to feed matching risk pillars.
 */
export function computeNarrativeZScores(
  items: AnalyzedStoryInput[],
  nowMs = Date.now()
): NarrativeZScoreRow[] {
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const dayKeys30: string[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    dayKeys30.push(new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10));
  }
  const dayIndexByDate = new Map(dayKeys30.map((d, idx) => [d, idx]));

  const countsByEvent = new Map<NewsEventType, number[]>();
  for (const et of NEWS_EVENT_TYPES) {
    countsByEvent.set(et, new Array<number>(30).fill(0));
  }

  for (const entry of items) {
    const day = entry.story.publishedAtUtc.slice(0, 10);
    const idx = dayIndexByDate.get(day);
    if (idx !== undefined) {
      const arr = countsByEvent.get(entry.classification.event_type);
      if (arr) arr[idx] = (arr[idx] ?? 0) + 1;
    }
  }

  return NEWS_EVENT_TYPES.map((et) => {
    const counts = countsByEvent.get(et) ?? new Array<number>(30).fill(0);
    const total30 = counts.reduce((a, b) => a + b, 0);
    const mean30 = total30 / 30;
    const baseline23 = counts.slice(0, 23);
    const meanBase = baseline23.reduce((a, b) => a + b, 0) / baseline23.length;
    const varBase = baseline23.reduce((acc, c) => acc + (c - meanBase) ** 2, 0) / baseline23.length;
    const stdBase = Math.max(0.35, Math.sqrt(varBase));

    const last7 = counts.slice(23);
    const mean7 = last7.reduce((a, b) => a + b, 0) / 7;
    const zCurrent = total30 >= 2 ? (mean7 - meanBase) / (stdBase / Math.sqrt(7)) : 0;
    const roundedZ = Math.round(zCurrent * 100) / 100;

    // Count consecutive trailing days where daily count broke > 2.0 sigma above the prior 23d baseline
    let consecutiveElevated = 0;
    for (let end = 29; end >= 23; end -= 1) {
      const dayCount = counts[end] ?? 0;
      const zDay = total30 >= 2 ? (dayCount - meanBase) / stdBase : 0;
      if (zDay > 2.0) consecutiveElevated += 1;
      else break;
    }

    const isRising = roundedZ > 2.0;
    const isEscalated3Days = consecutiveElevated >= 3;
    const mappedCategory = EVENT_TO_DEFAULT_CATEGORIES[et][0] ?? "credit";
    const categoryBoostPts = isEscalated3Days
      ? round3(clamp(0.35 + 0.1 * (roundedZ - 2.0), 0.35, 0.75))
      : 0;

    return {
      eventType: et,
      label: EVENT_TYPE_LABELS[et],
      countToday: counts[dayIndexByDate.get(todayUtc) ?? 29] ?? 0,
      avg7dPerDay: Math.round(mean7 * 100) / 100,
      avg30dPerDay: Math.round(mean30 * 100) / 100,
      zScore: roundedZ,
      consecutiveElevatedDays: consecutiveElevated,
      isRising,
      isEscalated3Days,
      mappedCategoryId: mappedCategory,
      categoryBoostPts,
    };
  }).sort((a, b) => b.zScore - a.zScore || b.avg7dPerDay - a.avg7dPerDay);
}

/**
 * Aggregates scored news stories and sustained narratives into bounded composite
 * (`±0.75`) and category (`±1.50` each) risk adjustments.
 */
export function evaluateNewsOverlay(
  items: AnalyzedStoryInput[],
  options?: {
    overlayEnabled?: boolean;
    nowMs?: number;
  }
): {
  scoredStories: ScoredNewsStoryView[];
  narratives: NarrativeZScoreRow[];
  overlay: NewsOverlaySummary;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const overlayEnabled = options?.overlayEnabled ?? true;

  const catAdjustments: Record<RiskCategoryId, number> = {
    credit: 0,
    valuation: 0,
    rates: 0,
    volatility: 0,
    trend: 0,
    macro: 0,
    breadth: 0,
    liquidity: 0,
    energy: 0,
  };

  let rawCompositeSum = 0;
  let llmUsedCount = 0;
  let geminiCount = 0;
  let anthropicCount = 0;

  const scoredStories: ScoredNewsStoryView[] = items.map((item) => {
    const { decayedRawImpactPts, compositeContributionPts } = scoreSingleAnalyzedStory(item, nowMs);
    rawCompositeSum += compositeContributionPts;

    if (item.classifierMode === "gemini") {
      geminiCount += 1;
      llmUsedCount += 1;
    } else if (item.classifierMode === "anthropic") {
      anthropicCount += 1;
      llmUsedCount += 1;
    }

    const touched =
      item.classification.categories_touched.length > 0
        ? item.classification.categories_touched
        : EVENT_TO_DEFAULT_CATEGORIES[item.classification.event_type];

    const perCatShare =
      (decayedRawImpactPts * NEWS_CATEGORY_IMPACT_SCALE) / Math.max(1, touched.length);
    for (const catId of touched) {
      if (catId in catAdjustments) {
        catAdjustments[catId] += perCatShare;
      }
    }

    return {
      id: item.story.id,
      headline: item.story.headline,
      snippet: item.story.snippet,
      sourceName: item.story.sourceName,
      sourceType: item.story.sourceType,
      url: item.story.url,
      publishedAtUtc: item.story.publishedAtUtc,
      corroborationCount: item.story.corroborationCount,
      corroboratingSources: item.story.corroboratingSources,
      sourceWeight: item.story.sourceWeight,
      classifierMode: item.classifierMode,
      eventType: item.classification.event_type,
      eventLabel: EVENT_TYPE_LABELS[item.classification.event_type],
      directionForEquities: item.classification.direction_for_equities,
      severity: item.classification.severity,
      confidence: item.classification.confidence,
      timeHorizon: item.classification.time_horizon,
      isNewInformation: item.classification.is_new_information,
      categoriesTouched: touched,
      affectedTickers: item.classification.affected_tickers,
      affectedSectors: item.classification.affected_sectors,
      affectedIndices: item.classification.affected_indices,
      keyNumbers: item.classification.key_numbers,
      oneSentenceWhy: item.classification.one_sentence_why,
      decayedRawImpactPts,
      compositeContributionPts,
      analyzedAtUtc: item.analyzedAtUtc,
    };
  });

  const narratives = computeNarrativeZScores(items, nowMs);
  for (const nar of narratives) {
    if (nar.isEscalated3Days && nar.categoryBoostPts > 0) {
      catAdjustments[nar.mappedCategoryId] += nar.categoryBoostPts;
    }
  }

  for (const meta of RISK_CATEGORY_METAS) {
    catAdjustments[meta.id] = overlayEnabled
      ? round3(clamp(catAdjustments[meta.id], -NEWS_MAX_CATEGORY_PTS, NEWS_MAX_CATEGORY_PTS))
      : 0;
  }

  // Sort scored stories newest / highest absolute impact first for clean feed inspection
  scoredStories.sort(
    (a, b) =>
      Math.abs(b.compositeContributionPts) - Math.abs(a.compositeContributionPts) ||
      Date.parse(b.publishedAtUtc) - Date.parse(a.publishedAtUtc)
  );

  const rawOverlayPts = round3(rawCompositeSum);
  const cappedOverlayPts = overlayEnabled
    ? round3(clamp(rawCompositeSum, -NEWS_MAX_TOTAL_OVERLAY_PTS, NEWS_MAX_TOTAL_OVERLAY_PTS))
    : 0;

  let classifierModeSummary = "Keyword Lexicon Fallback";
  if (llmUsedCount > 0) {
    const activeName = geminiCount >= anthropicCount ? "Gemini" : "Anthropic";
    classifierModeSummary =
      llmUsedCount === items.length
        ? `${activeName} Schema Classifier`
        : `${activeName} (${llmUsedCount}) + Lexicon Fallback (${items.length - llmUsedCount})`;
  }

  return {
    scoredStories,
    narratives,
    overlay: {
      asOfUtc: new Date(nowMs).toISOString(),
      overlayEnabled,
      rawOverlayPts,
      cappedOverlayPts,
      categoryAdjustments: catAdjustments,
      activeStoryCount: items.length,
      elevatedNarrativeCount: narratives.filter((n) => n.isRising || n.isEscalated3Days).length,
      classifierModeSummary,
    },
  };
}
