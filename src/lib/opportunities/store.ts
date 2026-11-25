import { eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import {
  DEFAULT_USER_RISK_PROFILE,
  OPTIONS_GUARDRAILS,
  SETTINGS_RISK_PROFILE_KEY,
  UserRiskProfileSchema,
  type UserRiskProfile,
} from "@/config/opportunities";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import {
  getNewsSettings,
  getRemainingDailyLlmCalls,
  loadNewsDashboardPayload,
} from "@/lib/news/pipeline";
import { DEMO_EQUITY_FUNDAMENTALS, DEMO_HOLDINGS_SEED } from "@/lib/opportunities/demo-data";
import {
  computeUniverseBreadthSnapshot,
  getCanonicalUniverseTickers,
  loadCachedFundamentals,
  refreshEquityFundamentalsUniverse,
  type UniverseBreadthSnapshot,
} from "@/lib/opportunities/fundamentals";
import { runEquityOpportunityScreener, type ScreenerResult } from "@/lib/opportunities/screener";
import { fetchLiveOptionChain, type OptionChainSnapshot } from "@/lib/options/chains";
import {
  evaluatePortfolioAndHedges,
  type LocalHoldingInput,
  type PortfolioStressSummary,
} from "@/lib/options/hedge";
import { buildDefinedRiskOptionIdeas, type OptionIdeaCard } from "@/lib/options/templates";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";
import type { NearTermScenarioItem } from "@/lib/scenarios/types";

export const UpsertHoldingSchema = z.object({
  id: z.number().int().positive().optional(),
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .transform((s) => s.toUpperCase()),
  shares: z.number().positive().max(10_000_000),
  costBasis: z.number().positive().max(1_000_000),
  sector: z.string().trim().max(64).nullable().optional(),
  note: z.string().trim().max(240).nullable().optional(),
});

export type UpsertHoldingInput = z.infer<typeof UpsertHoldingSchema>;

export interface OpportunitiesDashboardPayload {
  mode: "DEMO" | "LIVE";
  asOfDate: string;
  fetchedAtUtc: string;
  liveCompositeRiskScore: number;
  simulatedRiskOverride: number | null;
  effectiveCompositeRiskScore: number;
  effectiveOptionsPermissionLevel: 1 | 2;
  treasury3mYieldPct: number | null;
  vixLevel: number | null;
  profile: UserRiskProfile;
  breadth: UniverseBreadthSnapshot;
  screener: ScreenerResult;
  optionIdeas: OptionIdeaCard[];
  scenarios: NearTermScenarioItem[];
  fundamentalsCount: number;
}

export interface PortfolioDashboardPayload {
  mode: "DEMO" | "LIVE";
  asOfDate: string;
  compositeRiskScore: number;
  effectiveOptionsPermissionLevel: 1 | 2;
  profile: UserRiskProfile;
  summary: PortfolioStressSummary;
  holdingOptionIdeas: OptionIdeaCard[];
  scenarios: NearTermScenarioItem[];
}

const DEMO_HOLDINGS_SEEDED_KEY = "portfolio:demo_holdings_seeded_v1";

const CHAIN_CACHE = new Map<string, { expiresMs: number; snap: OptionChainSnapshot }>();

export function effectiveOptionsLevel(profile: UserRiskProfile): 1 | 2 {
  return profile.optionsPermissionLevel === 2 && profile.optionsLevel2Confirmed ? 2 : 1;
}

export function getUserRiskProfile(db?: BetterSQLite3Database<typeof schema>): UserRiskProfile {
  try {
    const conn = db ?? getDb();
    const row = conn
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, SETTINGS_RISK_PROFILE_KEY))
      .get();
    if (!row) return structuredClone(DEFAULT_USER_RISK_PROFILE);
    const parsed = UserRiskProfileSchema.partial().parse(JSON.parse(row.valueJson));
    return {
      ...DEFAULT_USER_RISK_PROFILE,
      ...parsed,
      optionsPermissionLevel:
        parsed.optionsPermissionLevel === 2 && parsed.optionsLevel2Confirmed ? 2 : 1,
    };
  } catch {
    return structuredClone(DEFAULT_USER_RISK_PROFILE);
  }
}

export function saveUserRiskProfile(
  update: Partial<UserRiskProfile>,
  db?: BetterSQLite3Database<typeof schema>
): UserRiskProfile {
  const current = getUserRiskProfile(db);
  const mergedRaw = {
    ...current,
    ...update,
    watchlistTickers: (update.watchlistTickers ?? current.watchlistTickers)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
    universeExtras: (update.universeExtras ?? current.universeExtras)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  };
  const safe = UserRiskProfileSchema.parse(mergedRaw);
  const normalized: UserRiskProfile = {
    ...safe,
    optionsPermissionLevel:
      safe.optionsPermissionLevel === 2 && safe.optionsLevel2Confirmed ? 2 : 1,
  };

  const conn = db ?? getDb();
  const now = new Date().toISOString();
  const json = JSON.stringify(normalized);
  conn
    .insert(schema.settings)
    .values({ key: SETTINGS_RISK_PROFILE_KEY, valueJson: json, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: json, updatedAt: now },
    })
    .run();
  return normalized;
}

export function listLocalHoldings(db?: BetterSQLite3Database<typeof schema>): LocalHoldingInput[] {
  const conn = db ?? getDb();
  const existing = conn.select().from(schema.holdings).all();

  // Only in DEMO mode without an injected test DB: seed realistic example holdings once on fresh DB.
  if (existing.length === 0 && getAppMode().mode === "DEMO" && !db) {
    const marker = conn
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, DEMO_HOLDINGS_SEEDED_KEY))
      .get();
    if (!marker) {
      const now = new Date().toISOString();
      for (const h of DEMO_HOLDINGS_SEED) {
        conn
          .insert(schema.holdings)
          .values({
            ticker: h.ticker,
            shares: h.shares,
            costBasis: h.costBasis,
            sector: h.sector,
            note: h.note,
            updatedAt: now,
          })
          .run();
      }
      conn
        .insert(schema.settings)
        .values({ key: DEMO_HOLDINGS_SEEDED_KEY, valueJson: "true", updatedAt: now })
        .onConflictDoNothing()
        .run();
      return conn.select().from(schema.holdings).all();
    }
  }

  return existing;
}

export function upsertLocalHolding(
  raw: UpsertHoldingInput,
  db?: BetterSQLite3Database<typeof schema>
): LocalHoldingInput {
  const input = UpsertHoldingSchema.parse(raw);
  const now = new Date().toISOString();
  const conn = db ?? getDb();
  const target =
    input.id !== undefined
      ? conn.select().from(schema.holdings).where(eq(schema.holdings.id, input.id)).get()
      : conn.select().from(schema.holdings).where(eq(schema.holdings.ticker, input.ticker)).get();

  if (target) {
    conn
      .update(schema.holdings)
      .set({
        ticker: input.ticker,
        shares: input.shares,
        costBasis: input.costBasis,
        sector: input.sector ?? target.sector,
        note: input.note ?? target.note,
        updatedAt: now,
      })
      .where(eq(schema.holdings.id, target.id))
      .run();
    return conn.select().from(schema.holdings).where(eq(schema.holdings.id, target.id)).get()!;
  }

  const res = conn
    .insert(schema.holdings)
    .values({
      ticker: input.ticker,
      shares: input.shares,
      costBasis: input.costBasis,
      sector: input.sector ?? null,
      note: input.note ?? null,
      updatedAt: now,
    })
    .returning()
    .get();
  return res;
}

export function deleteLocalHolding(id: number, db?: BetterSQLite3Database<typeof schema>): boolean {
  const conn = db ?? getDb();
  const existing = conn.select().from(schema.holdings).where(eq(schema.holdings.id, id)).get();
  if (!existing) return false;
  conn.delete(schema.holdings).where(eq(schema.holdings.id, id)).run();
  return true;
}

async function getCachedOrLiveChain(params: {
  symbol: string;
  minDte: number;
  maxDte: number;
  targetDte?: number;
  avoidEarningsDate?: string | null;
  vixLevel?: number | null;
  fallbackSpotPrice?: number | null;
  fallbackIvPct?: number | null;
  forceRefresh?: boolean;
}): Promise<OptionChainSnapshot> {
  const cacheKey = `${params.symbol.toUpperCase()}:${params.minDte}-${params.maxDte}`;
  const nowMs = Date.now();
  if (!params.forceRefresh) {
    const cached = CHAIN_CACHE.get(cacheKey);
    if (cached && cached.expiresMs > nowMs) {
      return cached.snap;
    }
  }
  const snap = await fetchLiveOptionChain(params);
  CHAIN_CACHE.set(cacheKey, { expiresMs: nowMs + 15 * 60_000, snap });
  return snap;
}

function getMacroRateAndVix(): {
  treasury3mYieldPct: number | null;
  vixLevel: number | null;
} {
  const mode = getAppMode().mode;
  const pointsMap = mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap(getSqlite());
  const dgs3mo =
    pointsMap.get("fred:DGS3MO")?.at(-1)?.value ??
    pointsMap.get("fred:TB3MS")?.at(-1)?.value ??
    pointsMap.get("fred:DGS2")?.at(-1)?.value ??
    null;
  const vixVal =
    pointsMap.get("cboe:VIX")?.at(-1)?.value ?? pointsMap.get("yahoo:^VIX")?.at(-1)?.value ?? null;
  return {
    treasury3mYieldPct: dgs3mo,
    vixLevel: vixVal,
  };
}

export async function loadOpportunitiesDashboardPayload(options?: {
  riskOverride?: number | null;
  refreshFundamentals?: boolean;
  refreshOptions?: boolean;
  allowLlmThesis?: boolean;
}): Promise<OpportunitiesDashboardPayload> {
  const mode = getAppMode().mode;
  const profile = getUserRiskProfile();
  const holdingsList = listLocalHoldings();
  const riskPayload = getRiskDashboardPayload();
  const phase4 = getPhase4CachedBundle();
  const newsPayload = loadNewsDashboardPayload();
  const newsSettings = getNewsSettings();
  const { treasury3mYieldPct, vixLevel } = getMacroRateAndVix();

  const liveScore = riskPayload.current.compositeScore;
  const effectiveScore =
    options?.riskOverride !== undefined && options?.riskOverride !== null
      ? Math.min(10, Math.max(0, options.riskOverride))
      : liveScore;

  let fundamentals = loadCachedFundamentals();

  if (mode === "LIVE" && (options?.refreshFundamentals || fundamentals.length < 10)) {
    const tickers = getCanonicalUniverseTickers(
      profile.watchlistTickers,
      options?.refreshFundamentals ? profile.universeExtras : profile.universeExtras.slice(0, 12),
      holdingsList.map((h) => h.ticker)
    );
    const refreshed = await refreshEquityFundamentalsUniverse({ tickers });
    if (refreshed.rows.length > 0) {
      fundamentals = loadCachedFundamentals();
    }
  }

  if (fundamentals.length === 0) {
    fundamentals = DEMO_EQUITY_FUNDAMENTALS;
  }

  const breadth = computeUniverseBreadthSnapshot(fundamentals);
  const remainingCalls =
    mode === "LIVE" && options?.allowLlmThesis
      ? getRemainingDailyLlmCalls(newsSettings.dailyCallBudget)
      : 0;

  const screener = await runEquityOpportunityScreener({
    fundamentals,
    watchlistTickers: profile.watchlistTickers,
    compositeRiskScore: effectiveScore,
    profile,
    newsPayload,
    treasury3mYieldPct,
    allowLlmThesis: Boolean(options?.allowLlmThesis),
    preferredLlmProvider: newsSettings.llmProvider,
    remainingDailyLlmCalls: remainingCalls,
  });

  if (mode === "LIVE" && screener.thesisAudits.length > 0) {
    const db = getDb();
    for (const audit of screener.thesisAudits) {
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
  }

  // Option ideas for focus liquid ETFs + top equity pick (plus any holding >=100 shares)
  const sharesMap = new Map<string, number>();
  for (const h of holdingsList) {
    sharesMap.set(h.ticker.toUpperCase(), (sharesMap.get(h.ticker.toUpperCase()) ?? 0) + h.shares);
  }
  const byTicker = new Map(fundamentals.map((f) => [f.ticker, f]));
  const optionTickers = Array.from(
    new Set([
      "SPY",
      "QQQ",
      ...(screener.topOpportunities[0] ? [screener.topOpportunities[0].ticker] : []),
      ...Array.from(sharesMap.entries())
        .filter(([, sh]) => sh >= OPTIONS_GUARDRAILS.minCoveredCallShares)
        .map(([sym]) => sym),
    ])
  ).slice(0, 4);

  const effectiveLevel = effectiveOptionsLevel(profile);
  const maxRiskTradeUsd = Math.max(
    400,
    (profile.riskCapitalUsd * profile.maxLossPerTradePct) / 100
  );
  const riskFreeRatePct = treasury3mYieldPct ?? 4.3;

  const chains = await Promise.all(
    optionTickers.map((sym) => {
      const f = byTicker.get(sym);
      return getCachedOrLiveChain({
        symbol: sym,
        minDte: profile.optionsMinDte,
        maxDte: profile.optionsMaxDte,
        avoidEarningsDate: f?.nextEarningsDate ?? null,
        vixLevel,
        fallbackSpotPrice: f?.price ?? (sym === "SPY" ? 590 : sym === "QQQ" ? 500 : 200),
        fallbackIvPct: f?.realizedVol20dPct ?? vixLevel ?? 20,
        forceRefresh: options?.refreshOptions,
      });
    })
  );

  const optionIdeas: OptionIdeaCard[] = [];
  for (const chain of chains) {
    const f = byTicker.get(chain.symbol);
    const cards = buildDefinedRiskOptionIdeas({
      chain,
      compositeScore: effectiveScore,
      effectivePermissionLevel: effectiveLevel,
      sharesHeldLocally: sharesMap.get(chain.symbol) ?? 0,
      maxRiskPerTradeUsd: maxRiskTradeUsd,
      betaVsSpy: f?.beta ?? (chain.symbol === "QQQ" ? 1.24 : 1.0),
      riskFreeRatePct,
      scenarios: phase4.nearTerm.scenarios,
    });
    optionIdeas.push(...cards);
  }

  return {
    mode,
    asOfDate: riskPayload.current.asOfDate,
    fetchedAtUtc: new Date().toISOString(),
    liveCompositeRiskScore: liveScore,
    simulatedRiskOverride: options?.riskOverride !== undefined ? options.riskOverride : null,
    effectiveCompositeRiskScore: effectiveScore,
    effectiveOptionsPermissionLevel: effectiveLevel,
    treasury3mYieldPct,
    vixLevel,
    profile,
    breadth,
    screener,
    optionIdeas,
    scenarios: phase4.nearTerm.scenarios,
    fundamentalsCount: fundamentals.length,
  };
}

export async function loadPortfolioDashboardPayload(options?: {
  refreshQuotes?: boolean;
}): Promise<PortfolioDashboardPayload> {
  const mode = getAppMode().mode;
  const profile = getUserRiskProfile();
  const holdingsList = listLocalHoldings();
  const riskPayload = getRiskDashboardPayload();
  const phase4 = getPhase4CachedBundle();
  const { treasury3mYieldPct, vixLevel } = getMacroRateAndVix();
  const riskFreeRatePct = treasury3mYieldPct ?? 4.3;

  const heldTickers = Array.from(
    new Set(["SPY", "QQQ", ...holdingsList.map((h) => h.ticker.toUpperCase())])
  );

  if (mode === "LIVE" && options?.refreshQuotes && heldTickers.length > 0) {
    await refreshEquityFundamentalsUniverse({ tickers: heldTickers });
  } else if (mode === "LIVE" && holdingsList.length > 0) {
    const existing = new Set(
      loadCachedFundamentals(heldTickers).map((f) => f.ticker.toUpperCase())
    );
    const missing = heldTickers.filter((t) => !existing.has(t));
    if (missing.length > 0) {
      await refreshEquityFundamentalsUniverse({ tickers: missing });
    }
  }

  const cachedQuotes = loadCachedFundamentals(heldTickers);
  const quotesByTicker = new Map<
    string,
    {
      price: number | null;
      beta: number | null;
      sector: string;
      sourceName: string;
      asOfDate: string | null;
    }
  >();
  for (const row of cachedQuotes) {
    quotesByTicker.set(row.ticker.toUpperCase(), {
      price: row.price,
      beta: row.beta,
      sector: row.sector,
      sourceName: row.sourceName,
      asOfDate: row.asOfDate,
    });
  }

  const spySpot = quotesByTicker.get("SPY")?.price ?? 590;
  const hedgeChain = await getCachedOrLiveChain({
    symbol: "SPY",
    minDte: OPTIONS_GUARDRAILS.hedgeMinDte,
    maxDte: OPTIONS_GUARDRAILS.hedgeMaxDte,
    targetDte: 120,
    vixLevel,
    fallbackSpotPrice: spySpot,
    fallbackIvPct: vixLevel ?? 18,
    forceRefresh: options?.refreshQuotes,
  });

  const summary = evaluatePortfolioAndHedges({
    holdings: holdingsList,
    quotesByTicker,
    profile,
    scenarios: phase4.nearTerm.scenarios,
    hedgeChain,
    riskFreeRatePct,
  });

  const effectiveLevel = effectiveOptionsLevel(profile);
  const holdingOptionIdeas: OptionIdeaCard[] = [];
  const eligible = summary.positions.filter((p) => p.eligibleForCoveredCall).slice(0, 2);

  for (const pos of eligible) {
    const ch = await getCachedOrLiveChain({
      symbol: pos.ticker,
      minDte: profile.optionsMinDte,
      maxDte: profile.optionsMaxDte,
      vixLevel,
      fallbackSpotPrice: pos.currentPrice ?? pos.costBasis,
      fallbackIvPct: vixLevel ?? 24,
    });
    const ideas = buildDefinedRiskOptionIdeas({
      chain: ch,
      compositeScore: riskPayload.current.compositeScore,
      effectivePermissionLevel: effectiveLevel,
      sharesHeldLocally: pos.shares,
      maxRiskPerTradeUsd: Math.max(
        500,
        (profile.riskCapitalUsd * profile.maxLossPerTradePct) / 100
      ),
      betaVsSpy: pos.betaVsSpy,
      riskFreeRatePct,
      scenarios: phase4.nearTerm.scenarios,
    }).filter((c) => c.strategyType === "Covered Call" || c.strategyType === "Collar");
    holdingOptionIdeas.push(...ideas);
  }

  return {
    mode,
    asOfDate: riskPayload.current.asOfDate,
    compositeRiskScore: riskPayload.current.compositeScore,
    effectiveOptionsPermissionLevel: effectiveLevel,
    profile,
    summary,
    holdingOptionIdeas,
    scenarios: phase4.nearTerm.scenarios,
  };
}
