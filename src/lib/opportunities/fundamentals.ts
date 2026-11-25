import YahooFinance from "yahoo-finance2";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  CORE_SP100_UNIVERSE,
  DEFAULT_OPPORTUNITY_WATCHLIST,
  DEFENSIVE_HEDGE_UNIVERSE,
} from "@/config/opportunities";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getAppMode } from "@/lib/mode";
import { DEMO_EQUITY_FUNDAMENTALS } from "@/lib/opportunities/demo-data";
import { computeEmpiricalDailyBeta } from "@/lib/options/hedge";

const yahooClient = new YahooFinance({
  suppressNotices: ["yahooSurvey"],
});

const YahooOhlcBarSchema = z.object({
  date: z.union([z.date(), z.string(), z.number()]),
  open: z.number().nullable().optional(),
  high: z.number().nullable().optional(),
  low: z.number().nullable().optional(),
  close: z.number().nullable().optional(),
});

const YahooChartSchema = z.object({
  quotes: z.array(YahooOhlcBarSchema).default([]),
});

interface OhlcPoint {
  observedAt: string;
  high: number;
  low: number;
  close: number;
}

function toIsoDay(raw: Date | string | number): string | null {
  const dt = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

function numOrNull(v: unknown, min = -1e9, max = 1e15): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (v < min || v > max) return null;
  return v;
}

function pctFromRatio(v: unknown): number | null {
  const n = numOrNull(v, -10, 50);
  return n === null ? null : Number((n * 100).toFixed(2));
}

function computeTechnicalsFromBars(
  bars: OhlcPoint[],
  spyBars: Array<{ observedAt: string; value: number }>
): {
  price: number | null;
  asOfDate: string;
  atr14: number | null;
  sma50: number | null;
  sma200: number | null;
  high52w: number | null;
  low52w: number | null;
  ret12mPct: number | null;
  ret1mPct: number | null;
  realizedVol20dPct: number | null;
  maxDrawdown1yPct: number | null;
  empiricalBeta: number | null;
} {
  const todayIso = new Date().toISOString().slice(0, 10);
  if (bars.length < 5) {
    return {
      price: null,
      asOfDate: todayIso,
      atr14: null,
      sma50: null,
      sma200: null,
      high52w: null,
      low52w: null,
      ret12mPct: null,
      ret1mPct: null,
      realizedVol20dPct: null,
      maxDrawdown1yPct: null,
      empiricalBeta: null,
    };
  }

  const recent = bars.slice(-260);
  const latest = recent.at(-1)!;
  const price = Number(latest.close.toFixed(2));

  const mean = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((s, v) => s + v, 0) / arr.length : null;

  const sma50Val = recent.length >= 40 ? mean(recent.slice(-50).map((b) => b.close)) : null;
  const sma200Val = recent.length >= 160 ? mean(recent.slice(-200).map((b) => b.close)) : null;

  const high52w = Math.max(...recent.slice(-252).map((b) => b.high));
  const low52w = Math.min(...recent.slice(-252).map((b) => b.low));

  // ATR(14) true range
  const trs: number[] = [];
  for (let i = Math.max(1, recent.length - 14); i < recent.length; i++) {
    const cur = recent[i]!;
    const prevClose = recent[i - 1]!.close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  const atr14Val = mean(trs);

  const prev252 = recent[Math.max(0, recent.length - 252)]!.close;
  const prev21 = recent[Math.max(0, recent.length - 22)]!.close;
  const ret12mPct = prev252 > 0 ? Number((((price - prev252) / prev252) * 100).toFixed(2)) : null;
  const ret1mPct = prev21 > 0 ? Number((((price - prev21) / prev21) * 100).toFixed(2)) : null;

  // 20D annualized realized volatility
  const logRets: number[] = [];
  for (let i = Math.max(1, recent.length - 20); i < recent.length; i++) {
    const a = recent[i - 1]!.close;
    const b = recent[i]!.close;
    if (a > 0 && b > 0) logRets.push(Math.log(b / a));
  }
  let realizedVol20dPct: number | null = null;
  if (logRets.length >= 10) {
    const avg = logRets.reduce((s, v) => s + v, 0) / logRets.length;
    const variance =
      logRets.reduce((s, v) => s + (v - avg) ** 2, 0) / Math.max(1, logRets.length - 1);
    realizedVol20dPct = Number((Math.sqrt(variance * 252) * 100).toFixed(2));
  }

  // 1Y max drawdown
  let peak = -Infinity;
  let maxDd = 0;
  for (const bar of recent) {
    peak = Math.max(peak, bar.close);
    if (peak > 0) {
      maxDd = Math.min(maxDd, ((bar.close - peak) / peak) * 100);
    }
  }

  const empirical = computeEmpiricalDailyBeta(
    recent.map((b) => ({ observedAt: b.observedAt, value: b.close })),
    spyBars
  );

  return {
    price,
    asOfDate: latest.observedAt,
    atr14: atr14Val !== null ? Number(atr14Val.toFixed(2)) : null,
    sma50: sma50Val !== null ? Number(sma50Val.toFixed(2)) : null,
    sma200: sma200Val !== null ? Number(sma200Val.toFixed(2)) : null,
    high52w: Number.isFinite(high52w) ? Number(high52w.toFixed(2)) : null,
    low52w: Number.isFinite(low52w) ? Number(low52w.toFixed(2)) : null,
    ret12mPct,
    ret1mPct,
    realizedVol20dPct,
    maxDrawdown1yPct: Number(maxDd.toFixed(2)),
    empiricalBeta: empirical?.beta ?? null,
  };
}

async function fetchYahooBars1Y(ticker: string): Promise<OhlcPoint[]> {
  const period1 = new Date(Date.now() - 410 * 86_400_000);
  const raw = await yahooClient.chart(
    ticker,
    { period1, interval: "1d" },
    { validateResult: false }
  );
  const parsed = YahooChartSchema.parse(raw);
  const byDay = new Map<string, OhlcPoint>();
  for (const row of parsed.quotes) {
    const close = row.close;
    if (typeof close !== "number" || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    const day = toIsoDay(row.date);
    if (!day) continue;
    const high = typeof row.high === "number" && row.high > 0 ? row.high : close;
    const low = typeof row.low === "number" && row.low > 0 ? row.low : close;
    byDay.set(day, { observedAt: day, high, low, close });
  }
  return Array.from(byDay.values()).sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

async function fetchSingleTickerFundamental(
  ticker: string,
  spyBars: Array<{ observedAt: string; value: number }>
): Promise<schema.EquityFundamentalRow | null> {
  try {
    const [bars, summaryRaw] = await Promise.all([
      fetchYahooBars1Y(ticker).catch(() => [] as OhlcPoint[]),
      yahooClient
        .quoteSummary(
          ticker,
          {
            modules: [
              "price",
              "assetProfile",
              "summaryDetail",
              "defaultKeyStatistics",
              "financialData",
              "calendarEvents",
            ],
          },
          { validateResult: false }
        )
        .catch(() => null),
    ]);

    const summary = (summaryRaw ?? {}) as {
      price?: {
        shortName?: string;
        longName?: string;
        regularMarketPrice?: number;
        marketCap?: number;
      };
      assetProfile?: { sector?: string };
      summaryDetail?: {
        trailingPE?: number;
        forwardPE?: number;
        beta?: number;
        fiftyTwoWeekHigh?: number;
        fiftyTwoWeekLow?: number;
        dividendYield?: number;
      };
      defaultKeyStatistics?: {
        enterpriseToEbitda?: number;
        pegRatio?: number;
        forwardPE?: number;
        beta?: number;
      };
      financialData?: {
        currentPrice?: number;
        operatingMargins?: number;
        returnOnEquity?: number;
        freeCashflow?: number;
        totalDebt?: number;
        ebitda?: number;
        revenueGrowth?: number;
      };
      calendarEvents?: {
        earnings?: {
          earningsDate?: Array<Date | string | number>;
        };
      };
    };

    const tech = computeTechnicalsFromBars(bars, spyBars);
    const price =
      tech.price ??
      numOrNull(summary.price?.regularMarketPrice, 0.01, 1_000_000) ??
      numOrNull(summary.financialData?.currentPrice, 0.01, 1_000_000);

    if (price === null) return null;

    const marketCap = numOrNull(summary.price?.marketCap, 1_000_000);
    const fcf = numOrNull(summary.financialData?.freeCashflow);
    const fcfYieldPct =
      fcf !== null && marketCap && marketCap > 0
        ? Number(((fcf / marketCap) * 100).toFixed(2))
        : pctFromRatio(summary.summaryDetail?.dividendYield);

    const totalDebt = numOrNull(summary.financialData?.totalDebt, 0);
    const ebitda = numOrNull(summary.financialData?.ebitda);
    const debtToEbitda =
      totalDebt !== null && ebitda !== null && ebitda > 0
        ? Number((totalDebt / ebitda).toFixed(2))
        : null;

    const rawEarnings = summary.calendarEvents?.earnings?.earningsDate?.[0];
    const nextEarningsDate = rawEarnings ? toIsoDay(rawEarnings) : null;

    const yahooBeta =
      numOrNull(summary.summaryDetail?.beta, -1, 5) ??
      numOrNull(summary.defaultKeyStatistics?.beta, -1, 5);
    const beta = ticker.toUpperCase() === "SPY" ? 1.0 : (tech.empiricalBeta ?? yahooBeta ?? 1.0);

    const hedgeInfo = DEFENSIVE_HEDGE_UNIVERSE.find((d) => d.ticker === ticker.toUpperCase());

    return {
      ticker: ticker.toUpperCase(),
      name:
        hedgeInfo?.name ??
        summary.price?.shortName ??
        summary.price?.longName ??
        ticker.toUpperCase(),
      sector:
        summary.assetProfile?.sector ??
        (hedgeInfo
          ? hedgeInfo.category === "treasury_cash"
            ? "Treasury Cash"
            : hedgeInfo.category === "real_asset"
              ? "Commodities / Real Assets"
              : "Defensive Sector ETF"
          : ticker === "SPY"
            ? "Broad Equity Index"
            : ticker === "QQQ"
              ? "Growth Equity Index"
              : "Equities"),
      price,
      trailingPe: numOrNull(summary.summaryDetail?.trailingPE, 1, 2000),
      forwardPe:
        numOrNull(summary.summaryDetail?.forwardPE, 1, 2000) ??
        numOrNull(summary.defaultKeyStatistics?.forwardPE, 1, 2000),
      evEbitda: numOrNull(summary.defaultKeyStatistics?.enterpriseToEbitda, 0.5, 1000),
      pegRatio: numOrNull(summary.defaultKeyStatistics?.pegRatio, -50, 200),
      fcfYieldPct,
      operatingMarginPct: pctFromRatio(summary.financialData?.operatingMargins),
      roePct: pctFromRatio(summary.financialData?.returnOnEquity),
      debtToEbitda,
      revenueGrowthPct: pctFromRatio(summary.financialData?.revenueGrowth),
      nextEarningsDate,
      beta,
      marketCap,
      atr14: tech.atr14,
      sma50: tech.sma50,
      sma200: tech.sma200,
      high52w: tech.high52w ?? numOrNull(summary.summaryDetail?.fiftyTwoWeekHigh, 0.01),
      low52w: tech.low52w ?? numOrNull(summary.summaryDetail?.fiftyTwoWeekLow, 0.01),
      ret12mPct: tech.ret12mPct,
      ret1mPct: tech.ret1mPct,
      realizedVol20dPct: tech.realizedVol20dPct,
      maxDrawdown1yPct: tech.maxDrawdown1yPct,
      sourceName: "Yahoo Finance QuoteSummary + 1Y Chart",
      sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(ticker.toUpperCase())}`,
      asOfDate: tech.asOfDate,
      fetchedAtUtc: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function getCanonicalUniverseTickers(
  watchlistTickers: string[] = DEFAULT_OPPORTUNITY_WATCHLIST,
  universeExtras: string[] = CORE_SP100_UNIVERSE,
  holdingTickers: string[] = []
): string[] {
  return Array.from(
    new Set([
      ...watchlistTickers.map((t) => t.trim().toUpperCase()),
      ...universeExtras.map((t) => t.trim().toUpperCase()),
      ...DEFENSIVE_HEDGE_UNIVERSE.map((d) => d.ticker),
      ...holdingTickers.map((t) => t.trim().toUpperCase()),
      "SPY",
      "QQQ",
    ])
  ).filter(Boolean);
}

/**
 * Fetches & persists batched Yahoo Finance fundamentals + 1Y daily price stats into SQLite
 * `equity_fundamentals`. Safe to run repeatedly (idempotent upsert by ticker PK).
 */
export async function refreshEquityFundamentalsUniverse(params?: {
  tickers?: string[];
  batchSize?: number;
}): Promise<{
  updatedCount: number;
  failedTickers: string[];
  rows: schema.EquityFundamentalRow[];
}> {
  if (getAppMode().mode === "DEMO") {
    return {
      updatedCount: DEMO_EQUITY_FUNDAMENTALS.length,
      failedTickers: [],
      rows: DEMO_EQUITY_FUNDAMENTALS,
    };
  }

  const db = getDb();
  const holdingRows = db.select().from(schema.holdings).all();
  const targetTickers =
    params?.tickers && params.tickers.length > 0
      ? Array.from(new Set(params.tickers.map((t) => t.toUpperCase())))
      : getCanonicalUniverseTickers(
          DEFAULT_OPPORTUNITY_WATCHLIST,
          CORE_SP100_UNIVERSE,
          holdingRows.map((h) => h.ticker)
        );

  const spyRaw = await fetchYahooBars1Y("SPY").catch(() => [] as OhlcPoint[]);
  const spySeries = spyRaw.map((b) => ({
    observedAt: b.observedAt,
    value: b.close,
  }));

  const chunkSize = params?.batchSize ?? 6;
  const rows: schema.EquityFundamentalRow[] = [];
  const failedTickers: string[] = [];

  for (let i = 0; i < targetTickers.length; i += chunkSize) {
    const chunk = targetTickers.slice(i, i + chunkSize);
    const settled = await Promise.all(chunk.map((t) => fetchSingleTickerFundamental(t, spySeries)));
    for (let j = 0; j < chunk.length; j++) {
      const row = settled[j];
      const sym = chunk[j]!;
      if (row) {
        db.insert(schema.equityFundamentals)
          .values(row)
          .onConflictDoUpdate({
            target: schema.equityFundamentals.ticker,
            set: {
              name: row.name,
              sector: row.sector,
              price: row.price,
              trailingPe: row.trailingPe,
              forwardPe: row.forwardPe,
              evEbitda: row.evEbitda,
              pegRatio: row.pegRatio,
              fcfYieldPct: row.fcfYieldPct,
              operatingMarginPct: row.operatingMarginPct,
              roePct: row.roePct,
              debtToEbitda: row.debtToEbitda,
              revenueGrowthPct: row.revenueGrowthPct,
              nextEarningsDate: row.nextEarningsDate,
              beta: row.beta,
              marketCap: row.marketCap,
              atr14: row.atr14,
              sma50: row.sma50,
              sma200: row.sma200,
              high52w: row.high52w,
              low52w: row.low52w,
              ret12mPct: row.ret12mPct,
              ret1mPct: row.ret1mPct,
              realizedVol20dPct: row.realizedVol20dPct,
              maxDrawdown1yPct: row.maxDrawdown1yPct,
              sourceName: row.sourceName,
              sourceUrl: row.sourceUrl,
              asOfDate: row.asOfDate,
              fetchedAtUtc: row.fetchedAtUtc,
            },
          })
          .run();
        rows.push(row);
      } else {
        failedTickers.push(sym);
      }
    }
    if (i + chunkSize < targetTickers.length) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  return {
    updatedCount: rows.length,
    failedTickers,
    rows,
  };
}

export function loadCachedFundamentals(tickers?: string[]): schema.EquityFundamentalRow[] {
  if (getAppMode().mode === "DEMO") {
    return tickers
      ? DEMO_EQUITY_FUNDAMENTALS.filter((r) => tickers.includes(r.ticker.toUpperCase()))
      : DEMO_EQUITY_FUNDAMENTALS;
  }

  const db = getDb();
  if (tickers && tickers.length > 0) {
    return db
      .select()
      .from(schema.equityFundamentals)
      .where(
        inArray(
          schema.equityFundamentals.ticker,
          tickers.map((t) => t.toUpperCase())
        )
      )
      .all();
  }
  return db.select().from(schema.equityFundamentals).all();
}

export function deleteMissingHoldingQuoteFallback(ticker: string) {
  return eq(schema.equityFundamentals.ticker, ticker.toUpperCase());
}

export interface UniverseBreadthSnapshot {
  sampleSize: number;
  pctAbove200Dma: number | null;
  pctAbove50Dma: number | null;
  near52wHighCount: number;
  near52wLowCount: number;
  asOfDate: string | null;
}

/**
 * Computes SPEC 2.4 universe breadth (% > 200-DMA, % > 50-DMA, and 52-week highs vs lows)
 * over the cached equity universe (excluding pure Treasury ETFs).
 */
export function computeUniverseBreadthSnapshot(
  rows: schema.EquityFundamentalRow[]
): UniverseBreadthSnapshot {
  const hedgeOnly = new Set(["SGOV", "SHY", "TIP", "GLD"]);
  const equities = rows.filter((r) => !hedgeOnly.has(r.ticker) && r.price !== null && r.price > 0);
  if (equities.length === 0) {
    return {
      sampleSize: 0,
      pctAbove200Dma: null,
      pctAbove50Dma: null,
      near52wHighCount: 0,
      near52wLowCount: 0,
      asOfDate: null,
    };
  }

  const with200 = equities.filter((r) => r.sma200 !== null && r.sma200 > 0);
  const above200 = with200.filter((r) => r.price! > r.sma200!);
  const with50 = equities.filter((r) => r.sma50 !== null && r.sma50 > 0);
  const above50 = with50.filter((r) => r.price! > r.sma50!);

  const near52wHighCount = equities.filter((r) => r.high52w && r.price! >= r.high52w * 0.95).length;
  const near52wLowCount = equities.filter((r) => r.low52w && r.price! <= r.low52w * 1.05).length;

  return {
    sampleSize: equities.length,
    pctAbove200Dma:
      with200.length > 0 ? Number(((above200.length / with200.length) * 100).toFixed(1)) : null,
    pctAbove50Dma:
      with50.length > 0 ? Number(((above50.length / with50.length) * 100).toFixed(1)) : null,
    near52wHighCount,
    near52wLowCount,
    asOfDate: equities[0]?.asOfDate ?? null,
  };
}
