import type Database from "better-sqlite3";
import { desc, eq, gte } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  DEFAULT_NEWS_SETTINGS,
  DEFAULT_NEWS_SOURCE_WEIGHTS,
  NEWS_EVENT_TYPES,
  type NewsEngineSettings,
  type NewsEventType,
  type NewsTimeHorizon,
} from "@/config/news";
import type { RiskCategoryId } from "@/config/indicators";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { getAppMode } from "@/lib/mode";
import { updateProviderHealth, recordRawResponse } from "@/lib/ingestion/store";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { computePhase4Bundle } from "@/lib/scenarios/snapshots";
import { buildBriefingFactsJson, generateDailyBriefingFromFacts } from "@/lib/news/briefing";
import {
  classifyStoriesBatch,
  classifyStoryWithLexicon,
  type LlmCallAuditRecord,
} from "@/lib/news/classifier";
import { deduplicateStories } from "@/lib/news/dedupe";
import {
  fetchAggregatedRssNews,
  fetchOfficialMacroNews,
  fetchSec8kNews,
} from "@/lib/news/providers";
import { evaluateNewsOverlay, type AnalyzedStoryInput } from "@/lib/news/scoring";
import type {
  CorroboratingSourceRef,
  DailyBriefingView,
  DeduplicatedStory,
  NewsDashboardPayload,
  NewsOverlaySummary,
  NewsSourceType,
  RawFetchedStory,
  ValidatedStoryClassification,
} from "@/lib/news/types";

const SETTINGS_NEWS_KEY = "news:settings_v1";

let demoNewsSettings: NewsEngineSettings = structuredClone(DEFAULT_NEWS_SETTINGS);
let demoNewsCache: NewsDashboardPayload | null = null;

export function mergeNewsSettings(raw?: Partial<NewsEngineSettings> | null): NewsEngineSettings {
  return {
    overlayEnabled: raw?.overlayEnabled ?? DEFAULT_NEWS_SETTINGS.overlayEnabled,
    llmProvider: raw?.llmProvider === "anthropic" ? "anthropic" : "gemini",
    dailyCallBudget:
      typeof raw?.dailyCallBudget === "number" && raw.dailyCallBudget >= 0
        ? Math.min(500, Math.round(raw.dailyCallBudget))
        : DEFAULT_NEWS_SETTINGS.dailyCallBudget,
    sourceToggles: {
      ...DEFAULT_NEWS_SETTINGS.sourceToggles,
      ...(raw?.sourceToggles ?? {}),
    },
    sourceWeights: {
      ...DEFAULT_NEWS_SOURCE_WEIGHTS,
      ...(raw?.sourceWeights ?? {}),
    },
  };
}

export function getNewsSettings(options?: {
  db?: BetterSQLite3Database<typeof schema>;
}): NewsEngineSettings {
  if (getAppMode().mode === "DEMO" && !options?.db) {
    return demoNewsSettings;
  }
  const db = options?.db ?? getDb();
  const row = db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, SETTINGS_NEWS_KEY))
    .get();
  if (!row) return mergeNewsSettings(null);
  try {
    return mergeNewsSettings(JSON.parse(row.valueJson) as Partial<NewsEngineSettings>);
  } catch {
    return mergeNewsSettings(null);
  }
}

export function saveNewsSettings(
  update: Partial<NewsEngineSettings>,
  options?: { db?: BetterSQLite3Database<typeof schema> }
): NewsEngineSettings {
  const current = getNewsSettings(options);
  const next = mergeNewsSettings({
    ...current,
    ...update,
    sourceToggles: { ...current.sourceToggles, ...(update.sourceToggles ?? {}) },
    sourceWeights: { ...current.sourceWeights, ...(update.sourceWeights ?? {}) },
  });

  if (getAppMode().mode === "DEMO" && !options?.db) {
    demoNewsSettings = next;
    if (demoNewsCache) {
      demoNewsCache = buildDemoNewsPayload(next);
    }
    return demoNewsSettings;
  }

  const db = options?.db ?? getDb();
  const now = new Date().toISOString();
  const payload = JSON.stringify(next);
  db.insert(schema.settings)
    .values({ key: SETTINGS_NEWS_KEY, valueJson: payload, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: payload, updatedAt: now },
    })
    .run();
  return next;
}

function recordLlmCall(audit: LlmCallAuditRecord, db: BetterSQLite3Database<typeof schema>): void {
  db.insert(schema.llmCalls)
    .values({
      calledAtUtc: audit.calledAtUtc,
      provider: audit.provider,
      model: audit.model,
      purpose: audit.purpose,
      promptTokens: audit.promptTokens,
      completionTokens: audit.completionTokens,
      estimatedCostUsd: audit.estimatedCostUsd,
      validationStatus: audit.validationStatus,
      errorMessage: audit.errorMessage,
    })
    .run();
}

export function getRemainingDailyLlmCalls(
  budget: number,
  db?: BetterSQLite3Database<typeof schema>
): number {
  const conn = db ?? getDb();
  const todayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const used = conn
    .select()
    .from(schema.llmCalls)
    .where(gte(schema.llmCalls.calledAtUtc, todayStart))
    .all().length;
  return Math.max(0, budget - used);
}

export function getRecentLlmCalls(limit = 20, db?: BetterSQLite3Database<typeof schema>) {
  const conn = db ?? getDb();
  return conn.select().from(schema.llmCalls).orderBy(desc(schema.llmCalls.id)).limit(limit).all();
}

function dbRowsToAnalyzedInputs(
  db: BetterSQLite3Database<typeof schema>,
  sinceDays = 30
): AnalyzedStoryInput[] {
  const cutoff = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
  const stories = db
    .select()
    .from(schema.newsStories)
    .where(gte(schema.newsStories.publishedAtUtc, cutoff))
    .orderBy(desc(schema.newsStories.publishedAtUtc))
    .all();

  if (stories.length === 0) return [];
  const analyses = db.select().from(schema.newsAnalysis).all();
  const analysisMap = new Map(analyses.map((a) => [a.storyId, a]));

  const out: AnalyzedStoryInput[] = [];
  for (const s of stories) {
    const a = analysisMap.get(s.id);
    if (!a) continue;

    let corrSources: CorroboratingSourceRef[] = [];
    let cats: RiskCategoryId[] = [];
    let tickers: string[] = [];
    let sectors: string[] = [];
    let indices: string[] = [];
    let keyNums: Array<{ value: string; unit: string }> = [];

    try {
      corrSources = JSON.parse(s.corroboratingSourcesJson) as CorroboratingSourceRef[];
      cats = JSON.parse(a.categoriesTouchedJson) as RiskCategoryId[];
      tickers = JSON.parse(a.affectedTickersJson) as string[];
      sectors = JSON.parse(a.affectedSectorsJson) as string[];
      indices = JSON.parse(a.affectedIndicesJson) as string[];
      keyNums = JSON.parse(a.keyNumbersJson) as Array<{ value: string; unit: string }>;
    } catch {
      // Safe defaults
    }

    const deduped: DeduplicatedStory = {
      id: s.id,
      clusterHash: s.clusterHash,
      contentHash: s.contentHash,
      headline: s.headline,
      snippet: s.snippet,
      sourceName: s.sourceName,
      sourceType: s.sourceType as NewsSourceType,
      url: s.url,
      publishedAtUtc: s.publishedAtUtc,
      fetchedAtUtc: s.fetchedAtUtc,
      corroborationCount: s.corroborationCount,
      corroboratingSources: corrSources,
      sourceWeight: s.sourceWeight,
    };

    const classification: ValidatedStoryClassification = {
      id: s.id,
      event_type: (NEWS_EVENT_TYPES as readonly string[]).includes(a.eventType)
        ? (a.eventType as NewsEventType)
        : "other",
      direction_for_equities: a.directionForEquities,
      severity: a.severity,
      confidence: a.confidence,
      time_horizon: a.timeHorizon as NewsTimeHorizon,
      is_new_information: a.isNewInformation,
      categories_touched: cats,
      affected_tickers: tickers,
      affected_sectors: sectors,
      affected_indices: indices,
      key_numbers: keyNums,
      one_sentence_why: a.oneSentenceWhy,
    };

    out.push({
      story: deduped,
      classification,
      classifierMode: a.classifierMode as "gemini" | "anthropic" | "lexicon_fallback",
      analyzedAtUtc: a.analyzedAtUtc,
    });
  }

  return out;
}

/**
 * Pure DB helper consumed by Risk Engine (`snapshots.ts`) without circular imports.
 */
export function getActiveNewsOverlayForRisk(options?: {
  db?: BetterSQLite3Database<typeof schema>;
}): NewsOverlaySummary {
  if (getAppMode().mode === "DEMO" && !options?.db) {
    return (demoNewsCache ?? buildDemoNewsPayload(demoNewsSettings)).overlay;
  }
  const db = options?.db ?? getDb();
  const settings = getNewsSettings({ db });
  const items = dbRowsToAnalyzedInputs(db, 30);
  return evaluateNewsOverlay(items, { overlayEnabled: settings.overlayEnabled }).overlay;
}

export function loadNewsDashboardPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
}): NewsDashboardPayload {
  if (getAppMode().mode === "DEMO" && !options?.db) {
    if (!demoNewsCache) demoNewsCache = buildDemoNewsPayload(demoNewsSettings);
    return demoNewsCache;
  }

  const db = options?.db ?? getDb();
  const settings = getNewsSettings({ db });
  const items = dbRowsToAnalyzedInputs(db, 30);
  const { scoredStories, narratives, overlay } = evaluateNewsOverlay(items, {
    overlayEnabled: settings.overlayEnabled,
  });

  const latestBriefRow = db
    .select()
    .from(schema.dailyBriefings)
    .orderBy(desc(schema.dailyBriefings.briefingDate), desc(schema.dailyBriefings.id))
    .limit(1)
    .get();

  let briefing: DailyBriefingView | null = null;
  if (latestBriefRow) {
    try {
      briefing = {
        briefingDate: latestBriefRow.briefingDate,
        kind: latestBriefRow.kind,
        headline: latestBriefRow.headline,
        markdownBody: latestBriefRow.markdownBody,
        generatorMode: latestBriefRow.generatorMode as DailyBriefingView["generatorMode"],
        facts: JSON.parse(latestBriefRow.factsJson) as DailyBriefingView["facts"],
        generatedAtUtc: latestBriefRow.generatedAtUtc,
      };
    } catch {
      briefing = null;
    }
  }

  return {
    stories: scoredStories,
    narratives,
    overlay,
    briefing,
    generatedAtUtc: new Date().toISOString(),
  };
}

/**
 * Runs full Phase 5 News Ingestion:
 * 1) Fetch enabled official RSS, SEC 8-K, Google/Yahoo RSS
 * 2) Dedupe + count independent corroborating sources + apply editable source weights
 * 3) Classify uncached stories (cached by content_hash) via batch LLM (15/call) or lexicon fallback
 * 4) Persist to news_stories & news_analysis cleanly and compute bounded overlay + Z-scores
 */
export async function runNewsIngestionPipeline(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  rawOverride?: RawFetchedStory[];
  forceLexicon?: boolean;
}): Promise<{
  fetchedCount: number;
  dedupedCount: number;
  newlyClassifiedCount: number;
  payload: NewsDashboardPayload;
}> {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const settings = getNewsSettings({ db });

  let rawStories: RawFetchedStory[] = [];
  if (options?.rawOverride) {
    rawStories = options.rawOverride;
  } else {
    const outcomes = await Promise.all([
      fetchOfficialMacroNews(settings.sourceToggles),
      fetchSec8kNews(settings.sourceToggles),
      fetchAggregatedRssNews(settings.sourceToggles),
    ]);

    for (const out of outcomes) {
      rawStories.push(...out.stories);
      if (out.endpoint !== "disabled") {
        recordRawResponse(
          {
            provider: out.providerKey,
            endpoint: out.endpoint,
            statusCode: out.statusCode,
            payloadText: JSON.stringify({
              storyCount: out.stories.length,
              sampleHeadlines: out.stories.slice(0, 3).map((s) => s.headline),
            }),
            errorMessage: out.error,
          },
          db,
          sqlite
        );
        updateProviderHealth(
          {
            provider: out.providerKey,
            ok: out.ok,
            latencyMs: out.latencyMs,
            error: out.error,
          },
          db
        );
      }
    }
  }

  const deduped = deduplicateStories(rawStories, settings.sourceWeights);
  const existingAnalysisRows = db.select().from(schema.newsAnalysis).all();
  const cachedByHash = new Map(existingAnalysisRows.map((a) => [a.contentHash, a]));
  const uncached: DeduplicatedStory[] = [];

  for (const s of deduped) {
    db.insert(schema.newsStories)
      .values({
        id: s.id,
        clusterHash: s.clusterHash,
        contentHash: s.contentHash,
        headline: s.headline,
        snippet: s.snippet,
        sourceName: s.sourceName,
        sourceType: s.sourceType,
        url: s.url,
        publishedAtUtc: s.publishedAtUtc,
        fetchedAtUtc: s.fetchedAtUtc,
        corroborationCount: s.corroborationCount,
        corroboratingSourcesJson: JSON.stringify(s.corroboratingSources),
        sourceWeight: s.sourceWeight,
      })
      .onConflictDoUpdate({
        target: schema.newsStories.id,
        set: {
          contentHash: s.contentHash,
          headline: s.headline,
          snippet: s.snippet,
          sourceName: s.sourceName,
          corroborationCount: s.corroborationCount,
          corroboratingSourcesJson: JSON.stringify(s.corroboratingSources),
          sourceWeight: s.sourceWeight,
          fetchedAtUtc: s.fetchedAtUtc,
        },
      })
      .run();

    const existingForStory = existingAnalysisRows.find((r) => r.storyId === s.id);
    if (existingForStory && existingForStory.contentHash === s.contentHash) {
      continue;
    }

    const cachedSameContent = cachedByHash.get(s.contentHash);
    if (cachedSameContent) {
      db.insert(schema.newsAnalysis)
        .values({
          ...cachedSameContent,
          storyId: s.id,
        })
        .onConflictDoUpdate({
          target: schema.newsAnalysis.storyId,
          set: { ...cachedSameContent, storyId: s.id },
        })
        .run();
      continue;
    }

    uncached.push(s);
  }

  if (uncached.length > 0) {
    const remaining = getRemainingDailyLlmCalls(settings.dailyCallBudget, db);
    const { results, audits } = await classifyStoriesBatch({
      stories: uncached,
      preferredProvider: settings.llmProvider,
      remainingDailyCalls: remaining,
      forceLexiconFallback: options?.forceLexicon,
    });

    for (const audit of audits) {
      recordLlmCall(audit, db);
    }

    const nowUtc = new Date().toISOString();
    for (const s of uncached) {
      const classified = results.get(s.id);
      if (!classified) continue;
      const scored = evaluateNewsOverlay(
        [
          {
            story: s,
            classification: classified.classification,
            classifierMode: classified.mode,
            analyzedAtUtc: nowUtc,
          },
        ],
        { overlayEnabled: true }
      ).scoredStories[0];

      db.insert(schema.newsAnalysis)
        .values({
          storyId: s.id,
          contentHash: s.contentHash,
          classifierMode: classified.mode,
          eventType: classified.classification.event_type,
          directionForEquities: classified.classification.direction_for_equities,
          severity: classified.classification.severity,
          confidence: classified.classification.confidence,
          timeHorizon: classified.classification.time_horizon,
          isNewInformation: classified.classification.is_new_information,
          categoriesTouchedJson: JSON.stringify(classified.classification.categories_touched),
          affectedTickersJson: JSON.stringify(classified.classification.affected_tickers),
          affectedSectorsJson: JSON.stringify(classified.classification.affected_sectors),
          affectedIndicesJson: JSON.stringify(classified.classification.affected_indices),
          keyNumbersJson: JSON.stringify(classified.classification.key_numbers),
          oneSentenceWhy: classified.classification.one_sentence_why,
          rawImpactPts: scored?.decayedRawImpactPts ?? 0,
          cappedImpactPts: scored?.compositeContributionPts ?? 0,
          analyzedAtUtc: nowUtc,
        })
        .onConflictDoUpdate({
          target: schema.newsAnalysis.storyId,
          set: {
            contentHash: s.contentHash,
            classifierMode: classified.mode,
            eventType: classified.classification.event_type,
            directionForEquities: classified.classification.direction_for_equities,
            severity: classified.classification.severity,
            confidence: classified.classification.confidence,
            timeHorizon: classified.classification.time_horizon,
            isNewInformation: classified.classification.is_new_information,
            categoriesTouchedJson: JSON.stringify(classified.classification.categories_touched),
            affectedTickersJson: JSON.stringify(classified.classification.affected_tickers),
            affectedSectorsJson: JSON.stringify(classified.classification.affected_sectors),
            affectedIndicesJson: JSON.stringify(classified.classification.affected_indices),
            keyNumbersJson: JSON.stringify(classified.classification.key_numbers),
            oneSentenceWhy: classified.classification.one_sentence_why,
            rawImpactPts: scored?.decayedRawImpactPts ?? 0,
            cappedImpactPts: scored?.compositeContributionPts ?? 0,
            analyzedAtUtc: nowUtc,
          },
        })
        .run();
    }
  }

  return {
    fetchedCount: rawStories.length,
    dedupedCount: deduped.length,
    newlyClassifiedCount: uncached.length,
    payload: loadNewsDashboardPayload({ db }),
  };
}

export async function generateAndSaveDailyBriefing(params: {
  risk: Parameters<typeof buildBriefingFactsJson>[0]["risk"];
  scenarios: Parameters<typeof buildBriefingFactsJson>[0]["scenarios"];
  news: Pick<NewsDashboardPayload, "stories" | "narratives" | "overlay">;
  kind?: "morning" | "manual" | "preopen";
  db?: BetterSQLite3Database<typeof schema>;
}): Promise<DailyBriefingView> {
  const { risk, scenarios, news, kind = "manual" } = params;
  const settings = getNewsSettings({ db: params.db });
  const facts = buildBriefingFactsJson({ risk, scenarios, news });

  if (getAppMode().mode === "DEMO" && !params.db) {
    const res = await generateDailyBriefingFromFacts({
      facts,
      preferredProvider: settings.llmProvider,
      remainingDailyCalls: 0,
      kind,
    });
    if (demoNewsCache) {
      demoNewsCache = { ...demoNewsCache, briefing: res.briefing };
    }
    return res.briefing;
  }

  const db = params.db ?? getDb();
  const remaining = getRemainingDailyLlmCalls(settings.dailyCallBudget, db);
  const { briefing, audit } = await generateDailyBriefingFromFacts({
    facts,
    preferredProvider: settings.llmProvider,
    remainingDailyCalls: remaining,
    kind,
  });

  if (audit) recordLlmCall(audit, db);

  db.insert(schema.dailyBriefings)
    .values({
      briefingDate: briefing.briefingDate,
      kind: briefing.kind,
      headline: briefing.headline,
      markdownBody: briefing.markdownBody,
      generatorMode: briefing.generatorMode,
      factsJson: JSON.stringify(briefing.facts),
      generatedAtUtc: briefing.generatedAtUtc,
    })
    .onConflictDoUpdate({
      target: [schema.dailyBriefings.briefingDate, schema.dailyBriefings.kind],
      set: {
        headline: briefing.headline,
        markdownBody: briefing.markdownBody,
        generatorMode: briefing.generatorMode,
        factsJson: JSON.stringify(briefing.facts),
        generatedAtUtc: briefing.generatedAtUtc,
      },
    })
    .run();

  return briefing;
}

/**
 * Deterministic DEMO Phase 5 news feed + narrative tracker + initial daily briefing.
 */
export function buildDemoNewsPayload(
  settings: NewsEngineSettings = DEFAULT_NEWS_SETTINGS
): NewsDashboardPayload {
  const nowMs = Date.parse("2026-11-25T16:00:00.000Z");
  const isoAgo = (hoursAgo: number) => new Date(nowMs - hoursAgo * 3_600_000).toISOString();

  const rawDemo: RawFetchedStory[] = [
    {
      headline:
        "High yield spreads widen 18 bps amid private credit redemption gates at mid-market BDC",
      snippet:
        "High-yield corporate OAS moved +18 bps to 372 bps after a private credit direct lending fund slowed redemptions to 5% quarterly cap.",
      sourceName: "Reuters",
      sourceType: "wire",
      url: "https://example.com/news/private-credit-hy",
      publishedAtUtc: isoAgo(3),
    },
    {
      headline:
        "High yield spreads widen 18 bps after mid-market private credit fund limits withdrawals",
      snippet:
        "Leveraged credit spreads edged higher alongside 5% withdrawal limits at direct lending funds.",
      sourceName: "Bloomberg",
      sourceType: "wire",
      url: "https://example.com/news/bbg-private-credit",
      publishedAtUtc: isoAgo(4),
    },
    {
      headline:
        "AI financing debt structures expand $28 billion as hyperscalers lease GPU clusters",
      snippet:
        "Off-balance-sheet data center debt and GPU lease commitments reached $28 billion this quarter for NVDA and MSFT compute builds.",
      sourceName: "Financial Times",
      sourceType: "wire",
      url: "https://example.com/news/ai-financing-ft",
      publishedAtUtc: isoAgo(6),
    },
    {
      headline: "Data center debt and AI financing risks attract scrutiny over leverage",
      snippet:
        "Analysts warned AI financing debt commitments could pressure free cash flow if software payback delays.",
      sourceName: "Wall Street Journal",
      sourceType: "wire",
      url: "https://example.com/news/ai-financing-wsj",
      publishedAtUtc: isoAgo(18),
    },
    {
      headline:
        "Hyperscaler AI financing deals push specialized data center credit issuance higher",
      snippet:
        "Structured AI financing facilities hit record monthly volume ahead of NVDA earnings guidance.",
      sourceName: "CNBC",
      sourceType: "wire",
      url: "https://example.com/news/ai-financing-cnbc",
      publishedAtUtc: isoAgo(44),
    },
    {
      headline: "Data center debt issuance highlights shifting AI financing risks",
      snippet:
        "Credit investors demanded higher covenants on AI financing special purpose vehicles.",
      sourceName: "Yahoo Finance",
      sourceType: "wire",
      url: "https://example.com/news/ai-financing-yf",
      publishedAtUtc: isoAgo(68),
    },
    {
      headline:
        "Federal Reserve releases FOMC minutes signaling patience on further rate cuts with CPI at 2.6%",
      snippet:
        "FOMC officials noted resilient labor conditions and CPI above the 2% target limit urgency for easing.",
      sourceName: "Federal Reserve",
      sourceType: "official",
      url: "https://www.federalreserve.gov/feeds/press_monetary.xml",
      publishedAtUtc: isoAgo(12),
    },
    {
      headline: "Nvidia data center revenue beats forecast on accelerating enterprise AI demand",
      snippet:
        "NVDA raised quarterly guidance with hyperscaler demand remaining supply constrained through next year.",
      sourceName: "Yahoo Finance",
      sourceType: "wire",
      url: "https://example.com/news/nvda-earnings",
      publishedAtUtc: isoAgo(28),
    },
    {
      headline:
        "Strait of Hormuz tanker delays lift Brent crude 3.4% on temporary shipping caution",
      snippet:
        "Oil supply transit warnings lifted Brent 3.4% toward $75 bbl though spare OPEC capacity remains steady.",
      sourceName: "MarketWatch",
      sourceType: "wire",
      url: "https://example.com/news/hormuz-oil",
      publishedAtUtc: isoAgo(36),
    },
  ];

  const deduped = deduplicateStories(rawDemo, settings.sourceWeights);
  const analyzed: AnalyzedStoryInput[] = deduped.map((story) => ({
    story,
    classification: classifyStoryWithLexicon(story),
    classifierMode: "lexicon_fallback",
    analyzedAtUtc: new Date(nowMs).toISOString(),
  }));

  const { scoredStories, narratives, overlay } = evaluateNewsOverlay(analyzed, {
    overlayEnabled: settings.overlayEnabled,
    nowMs,
  });

  // Compute deterministic DEMO briefing from bundled risk & scenario fixtures
  const demoMap = buildDemoHistorySeriesMap();
  const phase3 = getPhase3CachedBundle();
  const baseRisk = computeCompositeRiskFromSeriesMap(demoMap, {
    asOfDate: phase3.asOfDate,
    newsOverlay: overlay.cappedOverlayPts,
    nowMs,
  });
  const scenarios = computePhase4Bundle({
    pointsMap: demoMap,
    phase3Bundle: phase3,
    asOfDate: phase3.asOfDate,
    mcPaths: 1000,
  });

  const facts = buildBriefingFactsJson({
    risk: {
      mode: "DEMO",
      current: baseRisk,
      deltas: {
        change1d: 0.14,
        change1w: 0.32,
        change1m: 0.45,
        prev1dDate: "2026-11-24",
        prev1wDate: "2026-11-18",
        prev1mDate: "2026-10-25",
      },
      waterfall1d: [],
      waterfall1w: [],
      topMovers1d: [],
      topMovers1w: [],
      history: [],
    },
    scenarios,
    news: { stories: scoredStories, narratives, overlay },
  });

  const brief = {
    briefingDate: phase3.asOfDate,
    kind: "morning",
    headline: `Composite Risk ${baseRisk.compositeScore.toFixed(2)}/10 (${baseRisk.band.name}) — AI financing & private credit watch`,
    markdownBody: [
      `## Headline`,
      `Composite Risk stands at ${baseRisk.compositeScore.toFixed(2)}/10 (Quant ${baseRisk.quantScore.toFixed(2)} + News Overlay ${overlay.cappedOverlayPts >= 0 ? "+" : ""}${overlay.cappedOverlayPts.toFixed(2)} pts).`,
      ``,
      `## What changed`,
      `Quant risk moved +0.14 pts on the day while deduplicated credit and AI financing stories contributed ${overlay.cappedOverlayPts >= 0 ? "+" : ""}${overlay.cappedOverlayPts.toFixed(2)} pts.`,
      ``,
      `## Why it matters`,
      `Private credit redemption limits and expanding off-balance-sheet AI financing commitments keep credit risk sensitivities elevated.`,
      ``,
      `## Scenarios`,
      facts.nearTermBreakdown.map((n) => `${n.name}: ${n.probabilityPct.toFixed(1)}%`).join(" | "),
      ``,
      `## What to watch`,
      `Monitor HY OAS spreads above 380 bps and FOMC rate-path repricing.`,
      ``,
      `## What would change the picture`,
      `Sustained narrowing of HY spreads and calmer VIX term structure would remove upward news pressure.`,
    ].join("\n"),
    generatorMode: "deterministic_json" as const,
    facts,
    generatedAtUtc: new Date(nowMs).toISOString(),
  };

  return {
    stories: scoredStories,
    narratives,
    overlay,
    briefing: brief,
    generatedAtUtc: new Date(nowMs).toISOString(),
  };
}
