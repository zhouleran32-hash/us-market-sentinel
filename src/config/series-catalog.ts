import type { ProviderName, SeriesFrequency } from "@/lib/providers/types";

export const RISK_CATEGORIES = [
  "Credit and Financing",
  "Valuation",
  "Rates and Policy",
  "Volatility and Market Structure",
  "Trend and Momentum",
  "Macro and Labor",
  "Breadth",
  "Liquidity",
  "Energy and Geopolitics",
] as const;

export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export type UnitTransform = "none" | "percent_to_bps" | "millions_to_billions";

export interface SanityRange {
  min: number;
  max: number;
}

export interface SeriesCatalogEntry {
  seriesId: string;
  provider: ProviderName;
  externalId: string;
  name: string;
  category: RiskCategory;
  unit: string;
  rawUnit: string;
  transform: UnitTransform;
  frequency: SeriesFrequency;
  sourceName: string;
  sourceUrl: string;
  isDelayed: boolean;
  sanityRange: SanityRange;
  lastVerifiedAt: string;
  staleAfterHours: number;
}

export interface IndicatorTileSpec {
  id: string;
  seriesId: string;
  label: string;
  category: RiskCategory;
  cadenceLabel: string;
  isEstimate?: boolean;
  isDashboardPulse?: boolean;
  explain: {
    definition: string;
    whyItMatters: string;
    historicalContext: string;
  };
}

export const LAST_ENDPOINT_AUDIT_DATE = "2026-11-25";

function fredEntry(
  externalId: string,
  name: string,
  category: RiskCategory,
  unit: string,
  rawUnit: string,
  transform: UnitTransform,
  frequency: SeriesFrequency,
  sanityRange: SanityRange,
  staleAfterHours: number
): SeriesCatalogEntry {
  return {
    seriesId: `fred:${externalId}`,
    provider: "fred",
    externalId,
    name,
    category,
    unit,
    rawUnit,
    transform,
    frequency,
    sourceName: `FRED (${externalId})`,
    sourceUrl: `https://fred.stlouisfed.org/series/${externalId}`,
    isDelayed: false,
    sanityRange,
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours,
  };
}

function yahooEntry(
  symbol: string,
  name: string,
  category: RiskCategory,
  unit: string,
  sanityRange: SanityRange
): SeriesCatalogEntry {
  return {
    seriesId: `yahoo:${symbol}`,
    provider: "yahoo",
    externalId: symbol,
    name,
    category,
    unit,
    rawUnit: unit,
    transform: "none",
    frequency: "intraday",
    sourceName: `Yahoo Finance (${symbol})`,
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    isDelayed: true,
    sanityRange,
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 72,
  };
}

export const SERIES_CATALOG: SeriesCatalogEntry[] = [
  // --- FRED Credit & Financing ---
  fredEntry(
    "BAMLH0A0HYM2",
    "US High-Yield Credit Spread (OAS)",
    "Credit and Financing",
    "bps",
    "%",
    "percent_to_bps",
    "daily",
    { min: 50, max: 3500 },
    96
  ),
  fredEntry(
    "BAMLH0A3HYC",
    "CCC & Lower Credit Spread (OAS)",
    "Credit and Financing",
    "bps",
    "%",
    "percent_to_bps",
    "daily",
    { min: 100, max: 6000 },
    96
  ),
  fredEntry(
    "BAMLC0A0CM",
    "US Investment-Grade Credit Spread (OAS)",
    "Credit and Financing",
    "bps",
    "%",
    "percent_to_bps",
    "daily",
    { min: 20, max: 1500 },
    96
  ),
  fredEntry(
    "BAA10Y",
    "Moody's Baa Corporate Spread vs 10Y Treasury",
    "Credit and Financing",
    "bps",
    "%",
    "percent_to_bps",
    "daily",
    { min: 20, max: 1500 },
    96
  ),
  fredEntry(
    "DRTSCILM",
    "Banks Tightening C&I Loan Standards (SLOOS)",
    "Credit and Financing",
    "%",
    "%",
    "none",
    "quarterly",
    { min: -80, max: 100 },
    2400
  ),
  fredEntry(
    "STLFSI4",
    "St. Louis Fed Financial Stress Index",
    "Credit and Financing",
    "index",
    "index",
    "none",
    "weekly",
    { min: -5, max: 15 },
    240
  ),
  fredEntry(
    "NFCI",
    "Chicago Fed National Financial Conditions Index",
    "Credit and Financing",
    "index",
    "index",
    "none",
    "weekly",
    { min: -3, max: 10 },
    240
  ),
  fredEntry(
    "VIXCLS",
    "CBOE Volatility Index VIX (FRED Long History 1990+)",
    "Volatility and Market Structure",
    "pts",
    "pts",
    "none",
    "daily",
    { min: 5, max: 150 },
    96
  ),

  // --- FRED Rates & Policy ---
  fredEntry(
    "DGS30",
    "30-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS20",
    "20-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS10",
    "10-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS7",
    "7-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS5",
    "5-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS3",
    "3-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS2",
    "2-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS1",
    "1-Year US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS6MO",
    "6-Month US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS3MO",
    "3-Month US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "DGS1MO",
    "1-Month US Treasury Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 20 },
    96
  ),
  fredEntry(
    "T10Y2Y",
    "10Y minus 2Y Treasury Curve",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: -5, max: 6 },
    96
  ),
  fredEntry(
    "T10Y3M",
    "10Y minus 3M Treasury Curve",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: -5, max: 6 },
    96
  ),
  fredEntry(
    "DFII10",
    "10-Year Real TIPS Yield",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: -3, max: 10 },
    96
  ),
  fredEntry(
    "T10YIE",
    "10-Year Inflation Breakeven",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: -1, max: 8 },
    96
  ),
  fredEntry(
    "THREEFYTP10",
    "10-Year Treasury Term Premium",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: -3, max: 8 },
    120
  ),
  fredEntry(
    "DFF",
    "Effective Federal Funds Rate",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 25 },
    96
  ),
  fredEntry(
    "DFEDTARU",
    "Fed Funds Target Upper Bound",
    "Rates and Policy",
    "%",
    "%",
    "none",
    "daily",
    { min: 0, max: 25 },
    168
  ),

  // --- FRED Macro & Labor ---
  fredEntry(
    "UNRATE",
    "US Unemployment Rate",
    "Macro and Labor",
    "%",
    "%",
    "none",
    "monthly",
    { min: 1, max: 30 },
    1100
  ),
  fredEntry(
    "SAHMREALTIME",
    "Real-Time Sahm Rule Recession Indicator",
    "Macro and Labor",
    "pp",
    "pp",
    "none",
    "monthly",
    { min: -1, max: 15 },
    1100
  ),
  fredEntry(
    "ICSA",
    "Initial Jobless Claims",
    "Macro and Labor",
    "claims",
    "claims",
    "none",
    "weekly",
    { min: 50_000, max: 10_000_000 },
    240
  ),
  fredEntry(
    "IC4WSA",
    "4-Week Average Jobless Claims",
    "Macro and Labor",
    "claims",
    "claims",
    "none",
    "weekly",
    { min: 50_000, max: 10_000_000 },
    240
  ),
  fredEntry(
    "PAYEMS",
    "Total Nonfarm Payrolls",
    "Macro and Labor",
    "k jobs",
    "k jobs",
    "none",
    "monthly",
    { min: 20_000, max: 250_000 },
    1100
  ),
  fredEntry(
    "CPIAUCSL",
    "Consumer Price Index (Headline Index)",
    "Macro and Labor",
    "index",
    "index",
    "none",
    "monthly",
    { min: 10, max: 1000 },
    1100
  ),
  fredEntry(
    "CPILFESL",
    "Core CPI (Ex Food & Energy Index)",
    "Macro and Labor",
    "index",
    "index",
    "none",
    "monthly",
    { min: 10, max: 1000 },
    1100
  ),
  fredEntry(
    "PCEPILFE",
    "Core PCE Price Index",
    "Macro and Labor",
    "index",
    "index",
    "none",
    "monthly",
    { min: 10, max: 1000 },
    1100
  ),
  fredEntry(
    "UMCSENT",
    "Univ. of Michigan Consumer Sentiment",
    "Macro and Labor",
    "index",
    "index",
    "none",
    "monthly",
    { min: 20, max: 150 },
    1100
  ),
  fredEntry(
    "CFNAI",
    "Chicago Fed National Activity Index",
    "Macro and Labor",
    "index",
    "index",
    "none",
    "monthly",
    { min: -25, max: 10 },
    1100
  ),
  fredEntry(
    "USREC",
    "NBER US Recession Indicator",
    "Macro and Labor",
    "flag",
    "flag",
    "none",
    "monthly",
    { min: 0, max: 1 },
    1200
  ),

  // --- FRED Liquidity ---
  fredEntry(
    "WALCL",
    "Federal Reserve Total Assets",
    "Liquidity",
    "USD B",
    "USD M",
    "millions_to_billions",
    "weekly",
    { min: 100, max: 25_000 },
    240
  ),
  fredEntry(
    "RRPONTSYD",
    "Overnight Reverse Repo (ON RRP)",
    "Liquidity",
    "USD B",
    "USD M",
    "millions_to_billions",
    "daily",
    { min: 0, max: 5_000 },
    96
  ),
  fredEntry(
    "WTREGEN",
    "US Treasury General Account (TGA)",
    "Liquidity",
    "USD B",
    "USD M",
    "millions_to_billions",
    "weekly",
    { min: 0, max: 5_000 },
    240
  ),
  fredEntry(
    "M2SL",
    "US M2 Money Supply",
    "Liquidity",
    "USD B",
    "USD B",
    "none",
    "monthly",
    { min: 100, max: 50_000 },
    1100
  ),
  fredEntry(
    "DTWEXBGS",
    "Broad Trade-Weighted US Dollar Index",
    "Liquidity",
    "index",
    "index",
    "none",
    "daily",
    { min: 50, max: 200 },
    120
  ),

  // --- FRED Energy ---
  fredEntry(
    "DCOILBRENTEU",
    "Brent Crude Spot Price (FRED)",
    "Energy and Geopolitics",
    "USD/bbl",
    "USD/bbl",
    "none",
    "daily",
    { min: 5, max: 300 },
    144
  ),
  fredEntry(
    "DCOILWTICO",
    "WTI Crude Spot Price (FRED)",
    "Energy and Geopolitics",
    "USD/bbl",
    "USD/bbl",
    "none",
    "daily",
    { min: -50, max: 300 },
    144
  ),

  // --- Yahoo Market Data (15-min delayed) ---
  yahooEntry("^GSPC", "S&P 500 Index", "Trend and Momentum", "pts", { min: 10, max: 50_000 }),
  yahooEntry("^NDX", "Nasdaq-100 Index", "Trend and Momentum", "pts", { min: 50, max: 100_000 }),
  yahooEntry("^IXIC", "Nasdaq Composite Index", "Trend and Momentum", "pts", {
    min: 50,
    max: 100_000,
  }),
  yahooEntry("^RUT", "Russell 2000 Index", "Breadth", "pts", { min: 50, max: 20_000 }),
  yahooEntry("SPY", "SPDR S&P 500 ETF Trust", "Trend and Momentum", "USD", { min: 10, max: 5_000 }),
  yahooEntry("QQQ", "Invesco QQQ Trust", "Trend and Momentum", "USD", { min: 10, max: 5_000 }),
  yahooEntry("RSP", "Invesco S&P 500 Equal Weight ETF", "Breadth", "USD", { min: 10, max: 2_000 }),
  yahooEntry("IWM", "iShares Russell 2000 ETF", "Breadth", "USD", { min: 10, max: 2_000 }),
  yahooEntry("HYG", "iShares High Yield Corporate Bond ETF", "Credit and Financing", "USD", {
    min: 10,
    max: 500,
  }),
  yahooEntry("LQD", "iShares Investment Grade Bond ETF", "Credit and Financing", "USD", {
    min: 10,
    max: 500,
  }),
  yahooEntry("TLT", "iShares 20+ Year Treasury Bond ETF", "Rates and Policy", "USD", {
    min: 10,
    max: 500,
  }),
  yahooEntry("^VIX", "CBOE Volatility Index (Yahoo)", "Volatility and Market Structure", "pts", {
    min: 5,
    max: 150,
  }),
  yahooEntry("^TNX", "10-Year Treasury Yield Index (Yahoo)", "Rates and Policy", "%", {
    min: 0,
    max: 20,
  }),
  yahooEntry("^MOVE", "ICE BofA MOVE Treasury Volatility Index", "Rates and Policy", "pts", {
    min: 20,
    max: 400,
  }),
  yahooEntry("DX-Y.NYB", "ICE US Dollar Index (DXY)", "Liquidity", "pts", { min: 50, max: 200 }),
  yahooEntry("CL=F", "WTI Crude Oil Futures", "Energy and Geopolitics", "USD/bbl", {
    min: 5,
    max: 300,
  }),
  yahooEntry("BZ=F", "Brent Crude Oil Futures", "Energy and Geopolitics", "USD/bbl", {
    min: 5,
    max: 300,
  }),
  yahooEntry("GC=F", "Gold Futures", "Energy and Geopolitics", "USD/oz", { min: 200, max: 20_000 }),
  yahooEntry("HG=F", "Copper Futures", "Energy and Geopolitics", "USD/lb", { min: 0.5, max: 20 }),
  yahooEntry(
    "BTC-USD",
    "Bitcoin Spot USD (Risk Sentiment)",
    "Volatility and Market Structure",
    "USD",
    { min: 100, max: 2_000_000 }
  ),

  // 11 SPDR Sector ETFs (Breadth)
  ...["XLK", "XLF", "XLE", "XLV", "XLY", "XLP", "XLI", "XLB", "XLU", "XLRE", "XLC"].map((sym) =>
    yahooEntry(sym, `SPDR Sector ETF (${sym})`, "Breadth", "USD", { min: 5, max: 2_000 })
  ),
  {
    seriesId: "yahoo:SPY_TRAILING_PE",
    provider: "yahoo",
    externalId: "SPY_TRAILING_PE",
    name: "SPY Trailing P/E Ratio (Valuation Proxy)",
    category: "Valuation",
    unit: "x",
    rawUnit: "x",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (SPY Quote)",
    sourceUrl: "https://finance.yahoo.com/quote/SPY",
    isDelayed: true,
    sanityRange: { min: 5, max: 100 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },

  // --- CBOE Volatility History ---
  {
    seriesId: "cboe:VIX",
    provider: "cboe",
    externalId: "VIX",
    name: "CBOE VIX Closing History",
    category: "Volatility and Market Structure",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE VIX CSV",
    sourceUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv",
    isDelayed: false,
    sanityRange: { min: 5, max: 150 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "cboe:VIX9D",
    provider: "cboe",
    externalId: "VIX9D",
    name: "CBOE 9-Day Volatility (VIX9D)",
    category: "Volatility and Market Structure",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE VIX9D CSV",
    sourceUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX9D_History.csv",
    isDelayed: false,
    sanityRange: { min: 5, max: 200 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "cboe:VIX3M",
    provider: "cboe",
    externalId: "VIX3M",
    name: "CBOE 3-Month Volatility (VIX3M)",
    category: "Volatility and Market Structure",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE VIX3M CSV",
    sourceUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX3M_History.csv",
    isDelayed: false,
    sanityRange: { min: 5, max: 150 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "cboe:VVIX",
    provider: "cboe",
    externalId: "VVIX",
    name: "CBOE Volatility of VIX (VVIX)",
    category: "Volatility and Market Structure",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE VVIX CSV",
    sourceUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VVIX_History.csv",
    isDelayed: false,
    sanityRange: { min: 30, max: 300 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "cboe:SKEW",
    provider: "cboe",
    externalId: "SKEW",
    name: "CBOE Tail-Risk Skew Index",
    category: "Volatility and Market Structure",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE SKEW CSV",
    sourceUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/SKEW_History.csv",
    isDelayed: false,
    sanityRange: { min: 80, max: 250 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "cboe:PUT_CALL",
    provider: "cboe",
    externalId: "PUT_CALL",
    name: "SPY / Market Put-Call Volume Ratio",
    category: "Volatility and Market Structure",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo SPY Options Volume",
    sourceUrl: "https://finance.yahoo.com/quote/SPY/options",
    isDelayed: true,
    sanityRange: { min: 0.2, max: 3.0 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },

  // --- Shiller & SSGA Valuation ---
  {
    seriesId: "shiller:CAPE",
    provider: "shiller",
    externalId: "CAPE",
    name: "Shiller Cyclically Adjusted P/E (Monthly)",
    category: "Valuation",
    unit: "x",
    rawUnit: "x",
    transform: "none",
    frequency: "monthly",
    sourceName: "Robert Shiller Dataset",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: false,
    sanityRange: { min: 3, max: 80 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "shiller:SP_PRICE",
    provider: "shiller",
    externalId: "SP_PRICE",
    name: "Shiller S&P Composite Monthly Price",
    category: "Valuation",
    unit: "pts",
    rawUnit: "pts",
    transform: "none",
    frequency: "monthly",
    sourceName: "Robert Shiller Dataset",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: false,
    sanityRange: { min: 1, max: 50_000 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "shiller:CPI",
    provider: "shiller",
    externalId: "CPI",
    name: "Shiller US Consumer Price Index (Monthly 1871+)",
    category: "Macro and Labor",
    unit: "index",
    rawUnit: "index",
    transform: "none",
    frequency: "monthly",
    sourceName: "Robert Shiller Dataset",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: false,
    sanityRange: { min: 1, max: 2000 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "shiller:RATE",
    provider: "shiller",
    externalId: "RATE",
    name: "Shiller Long 10Y Treasury Rate (Monthly 1871+)",
    category: "Rates and Policy",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "monthly",
    sourceName: "Robert Shiller Dataset",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: false,
    sanityRange: { min: 0.1, max: 25 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "shiller:TRP",
    provider: "shiller",
    externalId: "TRP",
    name: "Shiller Real Total Return Price (Monthly 1871+)",
    category: "Valuation",
    unit: "index",
    rawUnit: "index",
    transform: "none",
    frequency: "monthly",
    sourceName: "Robert Shiller Dataset",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: false,
    sanityRange: { min: 10, max: 100_000_000 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "ssga:SPY_TOP10_WEIGHT",
    provider: "ssga",
    externalId: "SPY_TOP10_WEIGHT",
    name: "Top-10 Holdings Weight in S&P 500 (SPY)",
    category: "Valuation",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "daily",
    sourceName: "SSGA SPY Daily Holdings",
    sourceUrl: "https://www.ssga.com/us/en/intermediary/etfs/spdr-sp-500-etf-trust-spy",
    isDelayed: false,
    sanityRange: { min: 5, max: 85 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 120,
  },

  // --- Derived Indicators ---
  {
    seriesId: "derived:CAPE_NOWCAST",
    provider: "derived",
    externalId: "CAPE_NOWCAST",
    name: "Shiller CAPE Nowcast (Estimated)",
    category: "Valuation",
    unit: "x",
    rawUnit: "x",
    transform: "none",
    frequency: "daily",
    sourceName: "Shiller + Yahoo ^GSPC Nowcast",
    sourceUrl: "http://www.econ.yale.edu/~shiller/data.htm",
    isDelayed: true,
    sanityRange: { min: 3, max: 80 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:EQUITY_RISK_PREMIUM",
    provider: "derived",
    externalId: "EQUITY_RISK_PREMIUM",
    name: "Equity Risk Premium (Fwd E/P minus 10Y)",
    category: "Valuation",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "daily",
    sourceName: "Manual Fwd P/E + 10Y Treasury",
    sourceUrl: "https://fred.stlouisfed.org/series/DGS10",
    isDelayed: false,
    sanityRange: { min: -10, max: 20 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 240,
  },
  {
    seriesId: "derived:VIX_TERM_RATIO",
    provider: "derived",
    externalId: "VIX_TERM_RATIO",
    name: "VIX / VIX3M Term Structure Ratio",
    category: "Volatility and Market Structure",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "CBOE VIX / VIX3M",
    sourceUrl: "https://www.cboe.com/tradable_products/vix/",
    isDelayed: false,
    sanityRange: { min: 0.3, max: 2.5 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:HYG_LQD_RATIO",
    provider: "derived",
    externalId: "HYG_LQD_RATIO",
    name: "HYG / LQD Credit Risk Appetite Ratio",
    category: "Credit and Financing",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (HYG / LQD)",
    sourceUrl: "https://finance.yahoo.com/quote/HYG",
    isDelayed: true,
    sanityRange: { min: 0.2, max: 2.0 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:HY_IG_GAP",
    provider: "derived",
    externalId: "HY_IG_GAP",
    name: "High-Yield minus Investment-Grade Spread Gap",
    category: "Credit and Financing",
    unit: "bps",
    rawUnit: "bps",
    transform: "none",
    frequency: "daily",
    sourceName: "FRED (BAMLH0A0HYM2 - BAMLC0A0CM)",
    sourceUrl: "https://fred.stlouisfed.org/series/BAMLH0A0HYM2",
    isDelayed: false,
    sanityRange: { min: 0, max: 3000 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:SPX_VS_200D",
    provider: "derived",
    externalId: "SPX_VS_200D",
    name: "S&P 500 Distance vs 200-Day Average",
    category: "Trend and Momentum",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (^GSPC)",
    sourceUrl: "https://finance.yahoo.com/quote/%5EGSPC",
    isDelayed: true,
    sanityRange: { min: -70, max: 100 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:QQQ_VS_200D",
    provider: "derived",
    externalId: "QQQ_VS_200D",
    name: "Nasdaq-100 (QQQ) Distance vs 200-Day Average",
    category: "Trend and Momentum",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (QQQ)",
    sourceUrl: "https://finance.yahoo.com/quote/QQQ",
    isDelayed: true,
    sanityRange: { min: -70, max: 120 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:RSP_SPY_RATIO",
    provider: "derived",
    externalId: "RSP_SPY_RATIO",
    name: "Equal-Weight vs Cap-Weight Ratio (RSP/SPY)",
    category: "Breadth",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (RSP / SPY)",
    sourceUrl: "https://finance.yahoo.com/quote/RSP",
    isDelayed: true,
    sanityRange: { min: 0.05, max: 2.0 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:IWM_SPY_RATIO",
    provider: "derived",
    externalId: "IWM_SPY_RATIO",
    name: "Small-Cap vs Large-Cap Ratio (IWM/SPY)",
    category: "Breadth",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (IWM / SPY)",
    sourceUrl: "https://finance.yahoo.com/quote/IWM",
    isDelayed: true,
    sanityRange: { min: 0.05, max: 2.0 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:SECTORS_ABOVE_200D",
    provider: "derived",
    externalId: "SECTORS_ABOVE_200D",
    name: "SPDR Sectors Above 200-Day Average",
    category: "Breadth",
    unit: "of 11",
    rawUnit: "count",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (11 SPDR ETFs)",
    sourceUrl: "https://finance.yahoo.com/quote/XLK",
    isDelayed: true,
    sanityRange: { min: 0, max: 11 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
  {
    seriesId: "derived:NET_LIQUIDITY",
    provider: "derived",
    externalId: "NET_LIQUIDITY",
    name: "US Fed Net Liquidity (WALCL - TGA - RRP)",
    category: "Liquidity",
    unit: "USD B",
    rawUnit: "USD B",
    transform: "none",
    frequency: "weekly",
    sourceName: "FRED (WALCL, WTREGEN, RRPONTSYD)",
    sourceUrl: "https://fred.stlouisfed.org/series/WALCL",
    isDelayed: false,
    sanityRange: { min: 500, max: 15_000 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 240,
  },
  {
    seriesId: "derived:CPI_YOY",
    provider: "derived",
    externalId: "CPI_YOY",
    name: "US Headline CPI Inflation (YoY %)",
    category: "Macro and Labor",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "monthly",
    sourceName: "FRED (CPIAUCSL)",
    sourceUrl: "https://fred.stlouisfed.org/series/CPIAUCSL",
    isDelayed: false,
    sanityRange: { min: -5, max: 25 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "derived:CORE_PCE_YOY",
    provider: "derived",
    externalId: "CORE_PCE_YOY",
    name: "US Core PCE Inflation (YoY %)",
    category: "Macro and Labor",
    unit: "%",
    rawUnit: "%",
    transform: "none",
    frequency: "monthly",
    sourceName: "FRED (PCEPILFE)",
    sourceUrl: "https://fred.stlouisfed.org/series/PCEPILFE",
    isDelayed: false,
    sanityRange: { min: -5, max: 20 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 1100,
  },
  {
    seriesId: "derived:COPPER_GOLD_RATIO",
    provider: "derived",
    externalId: "COPPER_GOLD_RATIO",
    name: "Copper / Gold Macro Cycle Ratio (x1000)",
    category: "Energy and Geopolitics",
    unit: "ratio",
    rawUnit: "ratio",
    transform: "none",
    frequency: "daily",
    sourceName: "Yahoo Finance (HG=F / GC=F)",
    sourceUrl: "https://finance.yahoo.com/quote/HG%3DF",
    isDelayed: true,
    sanityRange: { min: 0.1, max: 20 },
    lastVerifiedAt: LAST_ENDPOINT_AUDIT_DATE,
    staleAfterHours: 96,
  },
];

export const SERIES_MAP = new Map<string, SeriesCatalogEntry>(
  SERIES_CATALOG.map((item) => [item.seriesId, item])
);

export const YAHOO_MARKET_SYMBOLS = SERIES_CATALOG.filter(
  (s) => s.provider === "yahoo" && s.externalId !== "SPY_TRAILING_PE"
).map((s) => s.externalId);

export const FRED_SERIES_IDS = SERIES_CATALOG.filter((s) => s.provider === "fred").map(
  (s) => s.externalId
);

export const SPDR_SECTOR_SYMBOLS = [
  "XLK",
  "XLF",
  "XLE",
  "XLV",
  "XLY",
  "XLP",
  "XLI",
  "XLB",
  "XLU",
  "XLRE",
  "XLC",
] as const;

export const INDICATOR_TILES: IndicatorTileSpec[] = [
  // Credit and Financing
  {
    id: "hy_oas",
    seriesId: "fred:BAMLH0A0HYM2",
    label: "High-Yield Credit Spread (OAS)",
    category: "Credit and Financing",
    cadenceLabel: "Daily (2h weekdays)",
    isDashboardPulse: true,
    explain: {
      definition:
        "Extra yield investors demand to hold US junk bonds over US Treasuries, converted to basis points (100 bps = 1%).",
      whyItMatters:
        "Rising spreads signal lenders pulling back from risky borrowers before equities finish pricing in defaults.",
      historicalContext: "Sub-350 bps is calm; 500+ bps historically marks serious credit stress.",
    },
  },
  {
    id: "ccc_oas",
    seriesId: "fred:BAMLH0A3HYC",
    label: "CCC & Lower Spread (OAS)",
    category: "Credit and Financing",
    cadenceLabel: "Daily",
    explain: {
      definition: "Option-adjusted credit spread for the lowest-rated junk corporate debt.",
      whyItMatters: "Weakest borrowers crack first when refinancing walls or growth slowdowns hit.",
      historicalContext: "Spikes above 1,000 bps often coincide with rising corporate defaults.",
    },
  },
  {
    id: "ig_oas",
    seriesId: "fred:BAMLC0A0CM",
    label: "Investment-Grade Spread (OAS)",
    category: "Credit and Financing",
    cadenceLabel: "Daily",
    explain: {
      definition: "Extra yield on high-grade corporate bonds over US Treasuries.",
      whyItMatters:
        "Widening investment-grade spreads indicate broad corporate funding stress, not just speculative names.",
      historicalContext:
        "Typically sits near 80–130 bps in normal expansions; surges above 200 bps in systemic stress.",
    },
  },
  {
    id: "baa10y",
    seriesId: "fred:BAA10Y",
    label: "Moody's Baa vs 10Y Treasury",
    category: "Credit and Financing",
    cadenceLabel: "Daily (Long History)",
    explain: {
      definition:
        "Long-running spread between Baa corporate yields and the 10-year Treasury yield.",
      whyItMatters:
        "Provides decades of clean credit-stress history since ICE BofA series only expose ~3 rolling years on FRED.",
      historicalContext: "Above 300 bps aligns with recessions and major equity drawdowns.",
    },
  },
  {
    id: "hy_ig_gap",
    seriesId: "derived:HY_IG_GAP",
    label: "High-Yield minus IG Spread Gap",
    category: "Credit and Financing",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition: "Difference between high-yield OAS and investment-grade OAS in basis points.",
      whyItMatters: "Measures whether risk aversion is concentrated in lower-quality borrowers.",
      historicalContext: "Sharp expansion signals credit differentiation and rising default risk.",
    },
  },
  {
    id: "hyg_lqd_ratio",
    seriesId: "derived:HYG_LQD_RATIO",
    label: "HYG / LQD Credit Ratio",
    category: "Credit and Financing",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition:
        "Price ratio of the High-Yield corporate ETF (HYG) to Investment-Grade ETF (LQD).",
      whyItMatters:
        "A falling ratio warns that investors are rotating out of risky credit into safer bonds.",
      historicalContext:
        "Often weakens ahead of S&P 500 corrections even when FRED OAS lags by a day.",
    },
  },
  {
    id: "sloos",
    seriesId: "fred:DRTSCILM",
    label: "Bank Loan Tightening (SLOOS)",
    category: "Credit and Financing",
    cadenceLabel: "Quarterly",
    explain: {
      definition:
        "Net percentage of US banks tightening standards for commercial & industrial loans.",
      whyItMatters:
        "When banks stop lending, corporate expansion and hiring slow down with a 1–3 quarter lag.",
      historicalContext: "Readings above 40% preceded the 2001, 2008, and 2020 recessions.",
    },
  },
  {
    id: "stlfsi4",
    seriesId: "fred:STLFSI4",
    label: "St. Louis Fed Financial Stress Index",
    category: "Credit and Financing",
    cadenceLabel: "Weekly",
    explain: {
      definition:
        "Composite of 18 weekly interest rate, yield spread, and market stress indicators centered at zero.",
      whyItMatters: "Above 0 signals above-average financial market friction.",
      historicalContext: "Values above +1.0 occurred during severe liquidity squeezes.",
    },
  },
  {
    id: "nfci",
    seriesId: "fred:NFCI",
    label: "Chicago Fed Financial Conditions",
    category: "Credit and Financing",
    cadenceLabel: "Weekly",
    explain: {
      definition: "Weekly gauge of money market, debt, and equity financing tightness.",
      whyItMatters: "Positive values indicate tighter-than-average financial conditions.",
      historicalContext: "Rising NFCI tends to pressure leveraged equities and small caps.",
    },
  },

  // Valuation
  {
    id: "cape_nowcast",
    seriesId: "derived:CAPE_NOWCAST",
    label: "Shiller CAPE Nowcast (Est.)",
    category: "Valuation",
    cadenceLabel: "Weekly / Daily Est.",
    isEstimate: true,
    isDashboardPulse: true,
    explain: {
      definition:
        "Cyclically adjusted P/E ratio using 10-year inflation-adjusted earnings, scaled from last month's Shiller value by today's S&P 500 level.",
      whyItMatters:
        "High starting valuations compress 5-to-10-year expected returns and worsen drawdown severity when shocks arrive.",
      historicalContext:
        "Historical median sits near 16x; readings above 30x occurred only in 1929, 1999–2000, 2021, and 2024–2026.",
    },
  },
  {
    id: "erp",
    seriesId: "derived:EQUITY_RISK_PREMIUM",
    label: "Equity Risk Premium (Fwd E/P - 10Y)",
    category: "Valuation",
    cadenceLabel: "Manual Fwd P/E + Daily 10Y",
    explain: {
      definition:
        "Forward S&P 500 earnings yield (100 ÷ Forward P/E) minus the 10-year US Treasury yield.",
      whyItMatters: "Measures how much extra yield stocks offer over risk-free government bonds.",
      historicalContext:
        "When ERP compresses near zero or negative, bonds compete aggressively with stocks.",
    },
  },
  {
    id: "spy_top10",
    seriesId: "ssga:SPY_TOP10_WEIGHT",
    label: "Top-10 Weight in S&P 500",
    category: "Valuation",
    cadenceLabel: "Daily (SSGA)",
    explain: {
      definition: "Combined portfolio weight of the 10 largest stocks inside SPY.",
      whyItMatters:
        "Extreme concentration leaves index investors vulnerable if a single mega-cap theme stumbles.",
      historicalContext: "Exceeded 2000 peak concentration (~27%) in 2023–2026.",
    },
  },

  // Rates and Policy
  {
    id: "dgs10",
    seriesId: "fred:DGS10",
    label: "10-Year US Treasury Yield (FRED)",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    isDashboardPulse: true,
    explain: {
      definition: "Benchmark US government 10-year borrowing rate.",
      whyItMatters:
        "Rapidly rising yields squeeze equity valuations and raise corporate refinancing costs.",
      historicalContext:
        "Both yield levels and sharp 3-month jumps (>50 bps) have triggered market volatility.",
    },
  },
  {
    id: "tnx_yahoo",
    seriesId: "yahoo:^TNX",
    label: "10-Year Yield Intraday (^TNX)",
    category: "Rates and Policy",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "Intraday CBOE 10-year Treasury yield index from Yahoo Finance.",
      whyItMatters:
        "Tracks yield moves in real time during US trading before FRED updates after the close.",
      historicalContext: "Useful cross-check during FOMC days and CPI releases.",
    },
  },
  {
    id: "dgs2",
    seriesId: "fred:DGS2",
    label: "2-Year US Treasury Yield",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition:
        "Short-term Treasury yield most sensitive to Federal Reserve policy expectations.",
      whyItMatters: "Signals whether bond traders expect rate hikes or emergency cuts.",
      historicalContext: "Sharp drops below Fed Funds often signal imminent recession cuts.",
    },
  },
  {
    id: "t10y2y",
    seriesId: "fred:T10Y2Y",
    label: "10Y - 2Y Yield Curve",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition: "10-year minus 2-year Treasury yield spread.",
      whyItMatters:
        "Inversions (< 0) reflect tight monetary policy; rapid un-inversions after an inversion often precede recessions.",
      historicalContext: "Inverted ahead of nearly every US recession since the 1970s.",
    },
  },
  {
    id: "t10y3m",
    seriesId: "fred:T10Y3M",
    label: "10Y - 3M Yield Curve",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition: "10-year minus 3-month Treasury bill spread.",
      whyItMatters: "Preferred by Federal Reserve researchers for 12-month recession forecasting.",
      historicalContext: "Sustained inversion has a low historical false-positive rate.",
    },
  },
  {
    id: "dfii10",
    seriesId: "fred:DFII10",
    label: "10-Year Real TIPS Yield",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition: "Inflation-adjusted 10-year risk-free Treasury yield.",
      whyItMatters:
        "High positive real yields raise the true hurdle rate for growth stocks and private credit.",
      historicalContext: "Moved from -1% in 2021 to +2%+ in 2023–2025.",
    },
  },
  {
    id: "t10yie",
    seriesId: "fred:T10YIE",
    label: "10-Year Breakeven Inflation",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition: "Market-implied average US CPI inflation over the next 10 years.",
      whyItMatters: "Rising breakevens constrain the Fed from cutting rates during a market drop.",
      historicalContext: "Anchored near 2.0–2.5% during stable regimes.",
    },
  },
  {
    id: "term_premium",
    seriesId: "fred:THREEFYTP10",
    label: "10-Year Term Premium",
    category: "Rates and Policy",
    cadenceLabel: "Daily",
    explain: {
      definition:
        "Extra compensation bondholders demand for holding long-term debt beyond expected rate paths.",
      whyItMatters: "Spikes reflect fiscal deficit concerns or bond-market volatility.",
      historicalContext: "Positive surges often pressure high-duration equities.",
    },
  },
  {
    id: "move",
    seriesId: "yahoo:^MOVE",
    label: "MOVE Bond Volatility Index",
    category: "Rates and Policy",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "Implied volatility of US Treasury options (the 'VIX for bonds').",
      whyItMatters:
        "Bond market turmoil spills directly into equity margin calls and bank balance sheets.",
      historicalContext: "Spiked above 140 during the March 2023 banking stress.",
    },
  },

  // Volatility and Market Structure
  {
    id: "vix_cboe",
    seriesId: "cboe:VIX",
    label: "CBOE VIX Volatility Index",
    category: "Volatility and Market Structure",
    cadenceLabel: "Daily / Intraday",
    isDashboardPulse: true,
    explain: {
      definition: "30-day expected annualized S&P 500 volatility implied by options prices.",
      whyItMatters:
        "Measures institutional demand for crash protection; spikes signal panic or forced deleveraging.",
      historicalContext: "Under 15 is calm; 20–25 is cautious; 30+ signals acute stress.",
    },
  },
  {
    id: "vix_term",
    seriesId: "derived:VIX_TERM_RATIO",
    label: "VIX / VIX3M Term Ratio",
    category: "Volatility and Market Structure",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition: "Ratio of 30-day VIX to 3-month VIX3M.",
      whyItMatters:
        "Values above 1.0 (backwardation) mean traders fear an immediate crash more than medium-term risk.",
      historicalContext: "Crossed 1.0 during every major market selloff.",
    },
  },
  {
    id: "vvix",
    seriesId: "cboe:VVIX",
    label: "CBOE VVIX (Vol of Vol)",
    category: "Volatility and Market Structure",
    cadenceLabel: "Daily",
    explain: {
      definition: "Expected volatility of the VIX index itself.",
      whyItMatters: "Rising VVIX shows dealers aggressively repricing tail-risk options.",
      historicalContext: "Readings above 110–120 often precede sharp VIX spikes.",
    },
  },
  {
    id: "skew",
    seriesId: "cboe:SKEW",
    label: "CBOE SKEW Index",
    category: "Volatility and Market Structure",
    cadenceLabel: "Daily",
    explain: {
      definition: "Measures relative demand for deep out-of-the-money S&P 500 puts vs calls.",
      whyItMatters:
        "Elevated SKEW (>140) means smart money is hedging tail risk even if headline VIX looks calm.",
      historicalContext: "Typically ranges from 115 to 155.",
    },
  },
  {
    id: "put_call",
    seriesId: "cboe:PUT_CALL",
    label: "Options Put/Call Ratio (SPY Fallback)",
    category: "Volatility and Market Structure",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition:
        "Ratio of put option volume to call option volume (computed from live SPY option chain volume while CBOE's static CSV is blocked).",
      whyItMatters: "Captures short-term hedging panic vs speculative call euphoria.",
      historicalContext:
        "Above 1.0 indicates heavy downside hedging; below 0.7 reflects strong call speculation.",
    },
  },

  // Trend and Momentum
  {
    id: "spx",
    seriesId: "yahoo:^GSPC",
    label: "S&P 500 Index (^GSPC)",
    category: "Trend and Momentum",
    cadenceLabel: "Intraday (15m delayed)",
    isDashboardPulse: true,
    explain: {
      definition: "Benchmark US large-cap equity index.",
      whyItMatters: "Primary gauge of US stock market trend and drawdown depth.",
      historicalContext:
        "Used for all drawdown definitions (10% correction, 20% bear market, 30%+ crash).",
    },
  },
  {
    id: "qqq",
    seriesId: "yahoo:QQQ",
    label: "Nasdaq-100 ETF (QQQ)",
    category: "Trend and Momentum",
    cadenceLabel: "Intraday (15m delayed)",
    isDashboardPulse: true,
    explain: {
      definition: "Liquid ETF tracking the top 100 non-financial Nasdaq companies.",
      whyItMatters:
        "Higher beta and tech/AI concentration often lead major upside and downside swings.",
      historicalContext: "Typically falls ~1.2x–1.4x S&P 500 drops during tech/rate selloffs.",
    },
  },
  {
    id: "spx_200d",
    seriesId: "derived:SPX_VS_200D",
    label: "S&P 500 vs 200-Day Moving Avg",
    category: "Trend and Momentum",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition:
        "Percentage distance of the S&P 500 above or below its 200-day simple moving average.",
      whyItMatters:
        "Institutional trend-followers cut exposure below the 200-DMA, increasing realized volatility.",
      historicalContext: "Most severe crashes occur after breaking below the 200-DMA.",
    },
  },
  {
    id: "qqq_200d",
    seriesId: "derived:QQQ_VS_200D",
    label: "QQQ vs 200-Day Moving Avg",
    category: "Trend and Momentum",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition: "Percentage distance of QQQ above or below its 200-day simple moving average.",
      whyItMatters: "Tracks momentum health of US mega-cap growth leadership.",
      historicalContext: "Deep negative readings signal growth-leadership breakdown.",
    },
  },

  // Macro and Labor
  {
    id: "unrate",
    seriesId: "fred:UNRATE",
    label: "US Unemployment Rate",
    category: "Macro and Labor",
    cadenceLabel: "Monthly",
    explain: {
      definition: "Share of the US labor force actively looking for work.",
      whyItMatters:
        "Rising unemployment reduces consumer spending and triggers corporate earnings recessions.",
      historicalContext:
        "Once unemployment starts rising meaningfully, it rarely reverses smoothly.",
    },
  },
  {
    id: "sahm",
    seriesId: "fred:SAHMREALTIME",
    label: "Sahm Rule Recession Indicator",
    category: "Macro and Labor",
    cadenceLabel: "Monthly",
    explain: {
      definition:
        "3-month average unemployment rate minus its lowest 3-month average over the prior 12 months.",
      whyItMatters: "Crossing +0.50 percentage points signals recession onset in real time.",
      historicalContext:
        "Triggered in every modern US recession since 1970 (with a brief near-miss in 2024).",
    },
  },
  {
    id: "ic4wsa",
    seriesId: "fred:IC4WSA",
    label: "Initial Jobless Claims (4-Wk Avg)",
    category: "Macro and Labor",
    cadenceLabel: "Weekly",
    explain: {
      definition: "Smoothed weekly count of Americans filing first-time unemployment claims.",
      whyItMatters: "Our earliest weekly warning sign of layoffs before monthly payrolls arrive.",
      historicalContext: "Sustained climbs above 260k–300k flag cooling labor demand.",
    },
  },
  {
    id: "cpi_yoy",
    seriesId: "derived:CPI_YOY",
    label: "Headline CPI Inflation (YoY)",
    category: "Macro and Labor",
    cadenceLabel: "Monthly (Derived)",
    explain: {
      definition: "12-month percent change in US Consumer Price Index.",
      whyItMatters:
        "Resurgent inflation forces tighter Fed policy and breaks stock/bond diversification.",
      historicalContext: "Readings above 4% historically lowered equity P/E multiples.",
    },
  },
  {
    id: "core_pce_yoy",
    seriesId: "derived:CORE_PCE_YOY",
    label: "Core PCE Inflation (YoY)",
    category: "Macro and Labor",
    cadenceLabel: "Monthly (Derived)",
    explain: {
      definition: "The Federal Reserve's preferred inflation gauge excluding food and energy.",
      whyItMatters: "Directly drives FOMC rate decisions.",
      historicalContext: "The Fed targets 2.0% annualized Core PCE.",
    },
  },
  {
    id: "umcsent",
    seriesId: "fred:UMCSENT",
    label: "Michigan Consumer Sentiment",
    category: "Macro and Labor",
    cadenceLabel: "Monthly",
    explain: {
      definition: "Household survey of personal finances and business outlook.",
      whyItMatters: "Plunging sentiment reflects inflation squeeze or job anxiety.",
      historicalContext: "Readings near 50–60 mark deep consumer pessimism.",
    },
  },
  {
    id: "cfnai",
    seriesId: "fred:CFNAI",
    label: "Chicago Fed National Activity Index",
    category: "Macro and Labor",
    cadenceLabel: "Monthly",
    explain: {
      definition: "Weighted average of 85 monthly US economic activity indicators.",
      whyItMatters: "Three-month averages below -0.70 signal heightened recession risk.",
      historicalContext: "Zero means trend US economic growth.",
    },
  },

  // Breadth
  {
    id: "sectors_200d",
    seriesId: "derived:SECTORS_ABOVE_200D",
    label: "SPDR Sectors Above 200-DMA",
    category: "Breadth",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition:
        "Number of the 11 S&P 500 SPDR sector ETFs trading above their 200-day moving average.",
      whyItMatters:
        "Healthy bull markets enjoy broad sector participation; narrow leadership breaks easily.",
      historicalContext: "Fewer than 4 of 11 above 200-DMA marks defensive market deterioration.",
    },
  },
  {
    id: "rsp_spy",
    seriesId: "derived:RSP_SPY_RATIO",
    label: "Equal-Weight vs Cap-Weight (RSP/SPY)",
    category: "Breadth",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "Ratio of equal-weighted S&P 500 (RSP) to market-cap-weighted SPY.",
      whyItMatters:
        "Falling RSP/SPY means only mega-caps are holding up the index while average stocks lag.",
      historicalContext: "Divergences often warn of internal market fragility.",
    },
  },
  {
    id: "iwm_spy",
    seriesId: "derived:IWM_SPY_RATIO",
    label: "Small-Cap vs Large-Cap (IWM/SPY)",
    category: "Breadth",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "Ratio of Russell 2000 small-caps (IWM) to SPY.",
      whyItMatters:
        "Small caps have more floating-rate debt and domestic exposure, making them early stress barometers.",
      historicalContext:
        "Sustained underperformance reflects tight credit and cautious risk appetite.",
    },
  },

  // Liquidity
  {
    id: "net_liquidity",
    seriesId: "derived:NET_LIQUIDITY",
    label: "US Fed Net Liquidity",
    category: "Liquidity",
    cadenceLabel: "Weekly (Derived)",
    explain: {
      definition:
        "Fed balance sheet (WALCL) minus Treasury General Account (WTREGEN) minus Reverse Repo (RRPONTSYD), in billions USD.",
      whyItMatters: "Measures net dollar reserves circulating in financial markets.",
      historicalContext: "Sharp 3-month liquidity drains correlate with tighter equity multiples.",
    },
  },
  {
    id: "dxy",
    seriesId: "yahoo:DX-Y.NYB",
    label: "US Dollar Index (DXY)",
    category: "Liquidity",
    cadenceLabel: "Intraday (15m delayed)",
    isDashboardPulse: true,
    explain: {
      definition: "Value of the US Dollar against a basket of six major foreign currencies.",
      whyItMatters:
        "A surging dollar tightens global dollar funding and hurts S&P 500 overseas earnings.",
      historicalContext: "Sharp DXY rallies frequently accompany global risk-off waves.",
    },
  },
  {
    id: "m2sl",
    seriesId: "fred:M2SL",
    label: "US M2 Money Supply",
    category: "Liquidity",
    cadenceLabel: "Monthly",
    explain: {
      definition: "Broad US money stock (cash, checking, savings, and retail money funds).",
      whyItMatters: "Contracting M2 growth removes excess liquidity tailwinds.",
      historicalContext:
        "Negative M2 growth in 2022–2023 was the first sustained contraction in decades.",
    },
  },

  // Energy and Geopolitics
  {
    seriesId: "yahoo:BZ=F",
    id: "brent",
    label: "Brent Crude Oil Futures",
    category: "Energy and Geopolitics",
    cadenceLabel: "Intraday (15m delayed)",
    isDashboardPulse: true,
    explain: {
      definition: "Global benchmark crude oil futures price per barrel.",
      whyItMatters:
        "Oil shocks tax consumers and reignite inflation, forcing central banks to stay hawkish.",
      historicalContext: "Major oil spikes played central roles in 1973, 1990, 2008, and 2022.",
    },
  },
  {
    id: "wti",
    seriesId: "yahoo:CL=F",
    label: "WTI Crude Oil Futures",
    category: "Energy and Geopolitics",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "US benchmark West Texas Intermediate crude oil price.",
      whyItMatters: "Drives US gasoline prices and headline inflation expectations.",
      historicalContext: "Fast 1-month surges above 20% often rattle growth expectations.",
    },
  },
  {
    id: "gold",
    seriesId: "yahoo:GC=F",
    label: "Gold Futures",
    category: "Energy and Geopolitics",
    cadenceLabel: "Intraday (15m delayed)",
    explain: {
      definition: "COMEX benchmark gold futures price per troy ounce.",
      whyItMatters:
        "Tracks safe-haven demand, geopolitical hedging, and currency debasement concerns.",
      historicalContext: "Often outperforms when real yields fall or geopolitical risk escalates.",
    },
  },
  {
    id: "copper_gold",
    seriesId: "derived:COPPER_GOLD_RATIO",
    label: "Copper / Gold Ratio (x1000)",
    category: "Energy and Geopolitics",
    cadenceLabel: "Daily (Derived)",
    explain: {
      definition:
        "Industrial copper futures price divided by gold futures price (scaled by 1,000 for readability).",
      whyItMatters:
        "Tracks global growth appetite (copper) relative to fear/defensive demand (gold).",
      historicalContext:
        "Falling ratios historically align with slowing manufacturing and lower 10Y yields.",
    },
  },
];
