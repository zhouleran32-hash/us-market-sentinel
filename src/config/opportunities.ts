import { z } from "zod";

export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "advanced"] as const;

export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const UserRiskProfileSchema = z.object({
  portfolioSizeUsd: z.number().min(100).max(100_000_000),
  riskCapitalUsd: z.number().min(100).max(100_000_000),
  reservedCashNote: z.string().trim().max(240),
  maxLossPerTradePct: z.number().min(0.1).max(10),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  optionsPermissionLevel: z.union([z.literal(1), z.literal(2)]),
  optionsLevel2Confirmed: z.boolean(),
  hedgeBudgetPct: z.number().min(0.25).max(10),
  optionsMinDte: z.number().int().min(14).max(120),
  optionsMaxDte: z.number().int().min(30).max(240),
  watchlistTickers: z.array(z.string().trim().min(1).max(12)).min(1).max(40),
  universeExtras: z.array(z.string().trim().min(1).max(12)).max(120),
});

export type UserRiskProfile = z.infer<typeof UserRiskProfileSchema>;

export const SETTINGS_RISK_PROFILE_KEY = "portfolio:risk_profile_v1";

/**
 * Editable default watchlist from SPEC.md Section 2.9 plus S&P 100 liquid core equities
 * across all major US GICS sectors so the factor screener scans ~50 liquid stocks cleanly.
 */
export const DEFAULT_OPPORTUNITY_WATCHLIST: string[] = [
  "SPY",
  "QQQ",
  "BRK-B",
  "MSFT",
  "TSLA",
  "SNDK",
  "PLTR",
  "MU",
  "NVDA",
  "AMZN",
  "GOOGL",
];

export const CORE_SP100_UNIVERSE: string[] = [
  "AAPL",
  "MSFT",
  "NVDA",
  "AMZN",
  "GOOGL",
  "META",
  "BRK-B",
  "LLY",
  "AVGO",
  "JPM",
  "XOM",
  "V",
  "UNH",
  "MA",
  "COST",
  "PG",
  "JNJ",
  "HD",
  "ABBV",
  "WMT",
  "MRK",
  "KO",
  "PEP",
  "BAC",
  "CVX",
  "CRM",
  "ADBE",
  "AMD",
  "NFLX",
  "ORCL",
  "TMO",
  "ABT",
  "ACN",
  "MCD",
  "CSCO",
  "LIN",
  "WFC",
  "TXN",
  "DHR",
  "CAT",
  "GE",
  "UNP",
  "AMGN",
  "HON",
  "TSLA",
  "PLTR",
  "MU",
  "SNDK",
];

export const DEFENSIVE_HEDGE_UNIVERSE: Array<{
  ticker: string;
  name: string;
  role: string;
  category: "defensive_equity" | "treasury_cash" | "real_asset" | "broad_hedge";
}> = [
  {
    ticker: "SGOV",
    name: "iShares 0-3 Month Treasury Bond ETF",
    role: "T-bill cash alternative earning front-end Treasury yield with minimal duration risk.",
    category: "treasury_cash",
  },
  {
    ticker: "SHY",
    name: "iShares 1-3 Year Treasury Bond ETF",
    role: "Short-duration sovereign liquidity buffer when equity volatility spikes.",
    category: "treasury_cash",
  },
  {
    ticker: "TIP",
    name: "iShares TIPS Bond ETF",
    role: "Inflation-protected Treasury exposure for stagflation or sticky CPI scenarios.",
    category: "real_asset",
  },
  {
    ticker: "GLD",
    name: "SPDR Gold Shares",
    role: "Uncorrelated crisis and sovereign/fiscal tail-risk store of value.",
    category: "real_asset",
  },
  {
    ticker: "XLP",
    name: "Consumer Staples Select Sector SPDR",
    role: "Defensive equity tilt with stable cash flows and low recession earnings elasticity.",
    category: "defensive_equity",
  },
  {
    ticker: "XLV",
    name: "Health Care Select Sector SPDR",
    role: "Defensive quality growth tilt less sensitive to tight bank credit.",
    category: "defensive_equity",
  },
  {
    ticker: "XLU",
    name: "Utilities Select Sector SPDR",
    role: "Regulated cash-flow defensive tilt that benefits when yields fall in a downturn.",
    category: "defensive_equity",
  },
];

export const DEFAULT_USER_RISK_PROFILE: UserRiskProfile = {
  portfolioSizeUsd: 100_000,
  riskCapitalUsd: 40_000,
  reservedCashNote:
    "Reserved $60,000 outside market risk capital for tuition, rent, and 6-month emergency fund.",
  maxLossPerTradePct: 1.0,
  experienceLevel: "intermediate",
  optionsPermissionLevel: 1,
  optionsLevel2Confirmed: false,
  hedgeBudgetPct: 1.5,
  optionsMinDte: 30,
  optionsMaxDte: 60,
  watchlistTickers: [...DEFAULT_OPPORTUNITY_WATCHLIST],
  universeExtras: [...CORE_SP100_UNIVERSE],
};

export interface FactorWeights {
  quality: number;
  value: number;
  growth: number;
  trend: number;
  safety: number;
  pullback: number;
  catalyst: number;
}

export type OpportunityRegime = "constructive" | "balanced" | "defensive";

/**
 * Computes explicit SPEC 2.9 factor weights from composite crash risk (0..10):
 * - Below 4: favors Growth and Trend.
 * - 4 to 7: balanced across all 7 factors.
 * - Above 7: tilts heavily toward Quality, Safety, Value and flags high-beta names.
 */
export function resolveFactorWeightsForRisk(compositeScore: number): {
  regime: OpportunityRegime;
  weights: FactorWeights;
  summary: string;
} {
  if (compositeScore < 4.0) {
    return {
      regime: "constructive",
      weights: {
        quality: 0.14,
        value: 0.1,
        growth: 0.24,
        trend: 0.22,
        safety: 0.08,
        pullback: 0.12,
        catalyst: 0.1,
      },
      summary:
        "Composite < 4.0 (Calm/Constructive): favors Growth (24%) and Trend (22%) alongside Quality (14%) and Pullback timing (12%).",
    };
  }

  if (compositeScore < 7.0) {
    return {
      regime: "balanced",
      weights: {
        quality: 0.2,
        value: 0.16,
        growth: 0.14,
        trend: 0.14,
        safety: 0.16,
        pullback: 0.1,
        catalyst: 0.1,
      },
      summary:
        "Composite 4.0–7.0 (Balanced): spreads weight across Quality (20%), Value (16%), Safety (16%), Growth (14%), and Trend (14%).",
    };
  }

  return {
    regime: "defensive",
    weights: {
      quality: 0.3,
      value: 0.24,
      growth: 0.04,
      trend: 0.04,
      safety: 0.28,
      pullback: 0.05,
      catalyst: 0.05,
    },
    summary:
      "Composite >= 7.0 (Defensive Regime): heavily tilts toward Quality (30%), Safety (28%), and Value (24%); penalizes high-beta & leveraged stocks.",
  };
}

export const OPTIONS_GUARDRAILS = {
  minOpenInterest: 500,
  maxBidAskSpreadPct: 8.0,
  minDte: 14,
  hedgeMinDte: 90,
  hedgeMaxDte: 180,
  minCoveredCallShares: 100,
  minIvHistoryDaysForRank: 30,
  earningsAvoidBufferDays: 10,
} as const;
