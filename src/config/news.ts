import type { RiskCategoryId } from "@/config/indicators";

export const NEWS_EVENT_TYPES = [
  "fed_policy",
  "inflation_data",
  "labor_data",
  "growth_data",
  "credit_stress",
  "bank_stress",
  "private_credit",
  "ai_capex_or_earnings",
  "ai_financing",
  "tech_regulation",
  "fiscal_policy",
  "trade_tariffs",
  "geopolitics",
  "energy_supply",
  "market_structure",
  "other",
] as const;

export type NewsEventType = (typeof NEWS_EVENT_TYPES)[number];

export const EVENT_TYPE_LABELS: Record<NewsEventType, string> = {
  fed_policy: "Fed Policy & Liquidity",
  inflation_data: "Inflation & Prices",
  labor_data: "Labor & Payrolls",
  growth_data: "Macro Growth & PMI",
  credit_stress: "High-Yield Credit Stress",
  bank_stress: "Banking & Funding Stress",
  private_credit: "Private Credit Stress",
  ai_capex_or_earnings: "AI Capex & Earnings",
  ai_financing: "AI Financing & Leverage",
  tech_regulation: "Tech Regulation & Antitrust",
  fiscal_policy: "Fiscal & Treasury Supply",
  trade_tariffs: "Trade & Tariffs",
  geopolitics: "Geopolitics & Conflict",
  energy_supply: "Energy & Hormuz Supply",
  market_structure: "Volatility & Market Structure",
  other: "General Market News",
};

export const EVENT_TO_DEFAULT_CATEGORIES: Record<NewsEventType, RiskCategoryId[]> = {
  fed_policy: ["rates", "liquidity"],
  inflation_data: ["macro", "rates"],
  labor_data: ["macro"],
  growth_data: ["macro", "trend"],
  credit_stress: ["credit"],
  bank_stress: ["credit", "liquidity"],
  private_credit: ["credit"],
  ai_capex_or_earnings: ["valuation", "trend"],
  ai_financing: ["credit", "valuation"],
  tech_regulation: ["valuation", "breadth"],
  fiscal_policy: ["rates", "liquidity"],
  trade_tariffs: ["macro", "energy"],
  geopolitics: ["energy", "volatility"],
  energy_supply: ["energy", "macro"],
  market_structure: ["volatility", "trend"],
  other: ["trend"],
};

export const TIME_HORIZON_HALF_LIFE_DAYS = {
  intraday: 1,
  days: 3,
  weeks: 10,
  months: 30,
  years: 90,
} as const;

export type NewsTimeHorizon = keyof typeof TIME_HORIZON_HALF_LIFE_DAYS;

export const ALLOWED_AFFECTED_SECTORS = [
  "Technology",
  "Financials",
  "Energy",
  "Healthcare",
  "Consumer Discretionary",
  "Consumer Staples",
  "Industrials",
  "Materials",
  "Utilities",
  "Real Estate",
  "Communication Services",
] as const;

export const ALLOWED_AFFECTED_INDICES = [
  "S&P 500",
  "Nasdaq-100",
  "Russell 2000",
  "Dow Jones",
  "High Yield Credit",
  "Treasury Yields",
  "WTI Crude",
  "VIX",
  "USD",
] as const;

export const DEFAULT_WATCHLIST_TICKERS = [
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
] as const;

export const ALLOWED_TRACKED_TICKERS = [
  ...DEFAULT_WATCHLIST_TICKERS,
  "AAPL",
  "META",
  "AVGO",
  "JPM",
  "BAC",
  "GS",
  "MS",
  "WFC",
  "XOM",
  "CVX",
  "UNH",
  "LLY",
  "JNJ",
  "V",
  "MA",
  "HD",
  "PG",
  "COST",
  "NFLX",
  "AMD",
  "ORCL",
  "CRM",
  "IWM",
  "HYG",
  "LQD",
  "TLT",
  "RSP",
  "XLK",
  "XLF",
  "XLE",
] as const;

export const TRACKED_SEC_CIKS: Array<{ ticker: string; cik: string; name: string }> = [
  { ticker: "MSFT", cik: "0000789019", name: "Microsoft Corp" },
  { ticker: "NVDA", cik: "0001045810", name: "NVIDIA Corp" },
  { ticker: "AMZN", cik: "0001018724", name: "Amazon.com Inc" },
  { ticker: "GOOGL", cik: "0001652044", name: "Alphabet Inc" },
  { ticker: "TSLA", cik: "0001318605", name: "Tesla Inc" },
  { ticker: "PLTR", cik: "0001321655", name: "Palantir Technologies" },
  { ticker: "MU", cik: "0000723125", name: "Micron Technology" },
  { ticker: "BRK-B", cik: "0001067983", name: "Berkshire Hathaway" },
];

export const DEFAULT_GOOGLE_NEWS_QUERIES: Array<{ query: string; tag: string }> = [
  { query: '"Federal Reserve" OR FOMC OR "interest rate" when:3d', tag: "fed_policy" },
  { query: '"private credit" OR "high yield spreads" OR default when:5d', tag: "credit_stress" },
  { query: '"AI capex" OR "data center debt" OR "AI financing" when:5d', tag: "ai_financing" },
  { query: '"Strait of Hormuz" OR "oil supply" OR OPEC when:5d', tag: "energy_supply" },
  { query: 'tariffs OR "Treasury yields" OR "bank stress" when:4d', tag: "macro_rates" },
  { query: 'SPY OR QQQ OR NVDA OR MSFT "stock market" when:3d', tag: "equities_watchlist" },
];

export const DEFAULT_NEWS_SOURCE_WEIGHTS: Record<string, number> = {
  "Federal Reserve": 1.35,
  BLS: 1.3,
  BEA: 1.3,
  "SEC EDGAR": 1.25,
  "US Treasury": 1.3,
  Reuters: 1.2,
  Bloomberg: 1.2,
  "Financial Times": 1.15,
  "Wall Street Journal": 1.15,
  CNBC: 1.0,
  MarketWatch: 0.95,
  "Yahoo Finance": 0.9,
  "Google News Wire": 0.85,
  "GDELT Wire": 0.8,
  Finnhub: 0.95,
  Default: 0.65,
};

export interface NewsSourceToggles {
  fed_rss: boolean;
  bls_bea_rss: boolean;
  sec_edgar: boolean;
  google_news: boolean;
  yahoo_rss: boolean;
  gdelt: boolean;
  finnhub: boolean;
}

export interface NewsEngineSettings {
  overlayEnabled: boolean;
  llmProvider: "gemini" | "anthropic";
  dailyCallBudget: number;
  sourceToggles: NewsSourceToggles;
  sourceWeights: Record<string, number>;
}

export const DEFAULT_NEWS_SETTINGS: NewsEngineSettings = {
  overlayEnabled: true,
  llmProvider: "gemini",
  dailyCallBudget: 40,
  sourceToggles: {
    fed_rss: true,
    bls_bea_rss: true,
    sec_edgar: true,
    google_news: true,
    yahoo_rss: true,
    gdelt: false, // Slow/timeout from current host network; toggleable in Settings
    finnhub: true,
  },
  sourceWeights: { ...DEFAULT_NEWS_SOURCE_WEIGHTS },
};

export const NEWS_MAX_TOTAL_OVERLAY_PTS = 0.75;
export const NEWS_MAX_SINGLE_STORY_PTS = 0.25;
export const NEWS_MAX_CATEGORY_PTS = 1.5;
export const NEWS_OVERLAY_IMPACT_SCALE = 0.14;
export const NEWS_CATEGORY_IMPACT_SCALE = 0.25;
export const NEWS_LLM_BATCH_SIZE = 15;
