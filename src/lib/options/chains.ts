import YahooFinance from "yahoo-finance2";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { OPTIONS_GUARDRAILS } from "@/config/opportunities";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getAppMode } from "@/lib/mode";
import { computeBlackScholes } from "@/lib/options/black-scholes";

export const YahooOptionContractSchema = z.object({
  contractSymbol: z.string(),
  strike: z.number().positive(),
  lastPrice: z.number().nonnegative().optional(),
  bid: z.number().nonnegative().optional(),
  ask: z.number().nonnegative().optional(),
  volume: z.number().nonnegative().optional(),
  openInterest: z.number().nonnegative().optional(),
  impliedVolatility: z.number().nonnegative().optional(),
  inTheMoney: z.boolean().optional(),
  expiration: z.union([z.date(), z.string(), z.number()]).optional(),
});

export const YahooOptionsResponseSchema = z.object({
  underlyingSymbol: z.string().optional(),
  expirationDates: z.array(z.union([z.date(), z.string(), z.number()])).default([]),
  quote: z
    .object({
      regularMarketPrice: z.number().positive().optional(),
    })
    .optional(),
  options: z
    .array(
      z.object({
        expirationDate: z.union([z.date(), z.string(), z.number()]),
        calls: z.array(YahooOptionContractSchema).default([]),
        puts: z.array(YahooOptionContractSchema).default([]),
      })
    )
    .default([]),
});

export interface LiquidOptionContract {
  contractSymbol: string;
  optionType: "call" | "put";
  strike: number;
  bid: number;
  ask: number;
  mid: number;
  spreadPct: number;
  volume: number;
  openInterest: number;
  ivPct: number;
  expirationDate: string; // YYYY-MM-DD
  dte: number;
  sourceName: string;
}

export interface IvHistorySummary {
  atmIvPct: number | null;
  historyDays: number;
  ivRank30dPct: number | null;
  ivPercentile30dPct: number | null;
  statusLabel: string;
}

export interface OptionChainSnapshot {
  symbol: string;
  spotPrice: number;
  expirationDate: string;
  dte: number;
  atmIvPct: number | null;
  ivHistory: IvHistorySummary;
  calls: LiquidOptionContract[];
  puts: LiquidOptionContract[];
  isModelEstimatedChain: boolean;
  sourceName: string;
  sourceUrl: string;
  fetchedAtUtc: string;
}

const yahooClient = new YahooFinance({
  suppressNotices: ["yahooSurvey"],
});

function toIsoDay(input: Date | string | number): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return dt.toISOString().slice(0, 10);
}

function daysBetweenIso(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Summarizes 30-day IV rank from SQLite daily `iv_history`.
 * Never fabricates IV rank when fewer than 30 daily points exist.
 */
export function getIvHistorySummary(
  symbol: string,
  currentAtmIvPct: number | null
): IvHistorySummary {
  const upper = symbol.toUpperCase();
  if (getAppMode().mode === "DEMO") {
    return {
      atmIvPct: currentAtmIvPct,
      historyDays: 1,
      ivRank30dPct: null,
      ivPercentile30dPct: null,
      statusLabel:
        currentAtmIvPct !== null
          ? `ATM IV ${currentAtmIvPct.toFixed(1)}% · Not enough IV history (<30d stored)`
          : "IV unavailable in demo mode",
    };
  }

  try {
    const db = getDb();
    const rows = db
      .select()
      .from(schema.ivHistory)
      .where(eq(schema.ivHistory.symbol, upper))
      .orderBy(desc(schema.ivHistory.asOfDate))
      .limit(90)
      .all();

    const historyDays = rows.length;
    if (currentAtmIvPct === null) {
      return {
        atmIvPct: null,
        historyDays,
        ivRank30dPct: null,
        ivPercentile30dPct: null,
        statusLabel: `Not enough IV history (${historyDays}/${OPTIONS_GUARDRAILS.minIvHistoryDaysForRank}d stored)`,
      };
    }

    if (historyDays < OPTIONS_GUARDRAILS.minIvHistoryDaysForRank) {
      return {
        atmIvPct: currentAtmIvPct,
        historyDays,
        ivRank30dPct: null,
        ivPercentile30dPct: null,
        statusLabel: `ATM IV ${currentAtmIvPct.toFixed(1)}% · Not enough IV history (${historyDays}/${OPTIONS_GUARDRAILS.minIvHistoryDaysForRank}d)`,
      };
    }

    const recent30 = rows.slice(0, 30).map((r) => r.atmIvPct);
    const minIv = Math.min(...recent30);
    const maxIv = Math.max(...recent30);
    const rank =
      maxIv - minIv > 0.25
        ? Math.min(100, Math.max(0, ((currentAtmIvPct - minIv) / (maxIv - minIv)) * 100))
        : 50;
    const belowCount = recent30.filter((v) => v <= currentAtmIvPct).length;
    const pct = (belowCount / recent30.length) * 100;

    return {
      atmIvPct: currentAtmIvPct,
      historyDays,
      ivRank30dPct: Number(rank.toFixed(1)),
      ivPercentile30dPct: Number(pct.toFixed(1)),
      statusLabel: `ATM IV ${currentAtmIvPct.toFixed(1)}% · 30d IV Rank ${rank.toFixed(0)}% (${historyDays}d history)`,
    };
  } catch {
    return {
      atmIvPct: currentAtmIvPct,
      historyDays: 0,
      ivRank30dPct: null,
      ivPercentile30dPct: null,
      statusLabel:
        currentAtmIvPct !== null
          ? `ATM IV ${currentAtmIvPct.toFixed(1)}% · Not enough IV history (<30d)`
          : "IV history unavailable",
    };
  }
}

export function archiveAtmIvSnapshot(params: {
  symbol: string;
  asOfDate: string;
  spotPrice: number;
  atmIvPct: number;
  vixLevel: number | null;
  sourceName: string;
}): void {
  if (getAppMode().mode === "DEMO") return;
  try {
    const db = getDb();
    const nowUtc = new Date().toISOString();
    const upper = params.symbol.toUpperCase();
    const existing = db
      .select()
      .from(schema.ivHistory)
      .where(
        and(eq(schema.ivHistory.symbol, upper), eq(schema.ivHistory.asOfDate, params.asOfDate))
      )
      .get();

    if (existing) {
      db.update(schema.ivHistory)
        .set({
          spotPrice: params.spotPrice,
          atmIvPct: params.atmIvPct,
          vixLevel: params.vixLevel,
          sourceName: params.sourceName,
          fetchedAtUtc: nowUtc,
        })
        .where(
          and(eq(schema.ivHistory.symbol, upper), eq(schema.ivHistory.asOfDate, params.asOfDate))
        )
        .run();
    } else {
      db.insert(schema.ivHistory)
        .values({
          symbol: upper,
          asOfDate: params.asOfDate,
          spotPrice: params.spotPrice,
          atmIvPct: params.atmIvPct,
          vixLevel: params.vixLevel,
          sourceName: params.sourceName,
          fetchedAtUtc: nowUtc,
        })
        .run();
    }
  } catch {
    // Non-fatal history archive error
  }
}

/**
 * Normalizes Yahoo Finance option rows against SPEC 2.9 liquidity & spread filters.
 */
export function filterLiquidOptionContracts(params: {
  rawContracts: z.infer<typeof YahooOptionContractSchema>[];
  optionType: "call" | "put";
  expirationDate: string;
  dte: number;
  sourceName: string;
  relaxedForHedge?: boolean;
}): LiquidOptionContract[] {
  const minOi = params.relaxedForHedge ? 100 : OPTIONS_GUARDRAILS.minOpenInterest;
  const maxSpread = params.relaxedForHedge ? 14 : OPTIONS_GUARDRAILS.maxBidAskSpreadPct;
  const out: LiquidOptionContract[] = [];

  for (const row of params.rawContracts) {
    const bid = typeof row.bid === "number" ? row.bid : 0;
    const ask = typeof row.ask === "number" ? row.ask : 0;
    const mid = bid > 0 && ask >= bid ? (bid + ask) / 2 : (row.lastPrice ?? 0);
    if (bid <= 0 || ask <= 0 || mid <= 0.05) continue;

    const spreadPct = ((ask - bid) / mid) * 100;
    const oi = Math.round(row.openInterest ?? 0);
    const vol = Math.round(row.volume ?? 0);
    if (oi < minOi) continue;
    if (spreadPct > maxSpread) continue;
    if (!params.relaxedForHedge && vol <= 0) continue;

    // Yahoo quotes impliedVolatility as decimal (e.g. 0.22 = 22%). Reject wild garbage quotes (> 250% or < 3%).
    const rawIv = row.impliedVolatility ?? 0;
    const ivPct = rawIv >= 0.03 && rawIv <= 2.5 ? Number((rawIv * 100).toFixed(2)) : 25;

    out.push({
      contractSymbol: row.contractSymbol,
      optionType: params.optionType,
      strike: Number(row.strike.toFixed(2)),
      bid: Number(bid.toFixed(2)),
      ask: Number(ask.toFixed(2)),
      mid: Number(mid.toFixed(2)),
      spreadPct: Number(spreadPct.toFixed(2)),
      volume: vol,
      openInterest: oi,
      ivPct,
      expirationDate: params.expirationDate,
      dte: params.dte,
      sourceName: params.sourceName,
    });
  }

  return out.sort((a, b) => a.strike - b.strike);
}

/**
 * Generates a clearly marked Black-Scholes model-estimated option chain when live market chains
 * are closed/offline or in DEMO mode so defined-risk analytics remain deterministic.
 */
export function buildEstimatedOptionChainSnapshot(params: {
  symbol: string;
  spotPrice: number;
  dte: number;
  atmIvPct: number;
  riskFreeRatePct?: number;
  dividendYieldPct?: number;
}): OptionChainSnapshot {
  const now = new Date();
  const expDate = new Date(now.getTime() + params.dte * 86_400_000).toISOString().slice(0, 10);
  const step =
    params.spotPrice >= 400 ? 10 : params.spotPrice >= 150 ? 5 : params.spotPrice >= 50 ? 2.5 : 1;
  const centerStrike = Math.round(params.spotPrice / step) * step;
  const r = (params.riskFreeRatePct ?? 4.3) / 100;
  const q = (params.dividendYieldPct ?? 1.2) / 100;
  const baseIv = params.atmIvPct / 100;
  const calls: LiquidOptionContract[] = [];
  const puts: LiquidOptionContract[] = [];

  for (let offset = -10; offset <= 10; offset++) {
    const strike = Number((centerStrike + offset * step).toFixed(2));
    if (strike <= 0) continue;
    // Slight realistic downside put skew (~+1.5% IV per 10% OTM)
    const moneyness = (params.spotPrice - strike) / params.spotPrice;
    const skewedIv = Math.max(0.1, baseIv + Math.max(0, moneyness) * 0.25);
    const ivPct = Number((skewedIv * 100).toFixed(2));

    for (const optionType of ["call", "put"] as const) {
      const bs = computeBlackScholes(optionType, {
        spot: params.spotPrice,
        strike,
        timeYears: params.dte / 365,
        riskFreeRate: r,
        dividendYield: q,
        volatility: skewedIv,
      });
      const mid = Math.max(0.25, Number(bs.price.toFixed(2)));
      const halfSpread = Math.max(0.02, Number((mid * 0.015).toFixed(2)));
      const contract: LiquidOptionContract = {
        contractSymbol: `${params.symbol.toUpperCase()}_${expDate}_${optionType[0]?.toUpperCase()}${strike}`,
        optionType,
        strike,
        bid: Number(Math.max(0.05, mid - halfSpread).toFixed(2)),
        ask: Number((mid + halfSpread).toFixed(2)),
        mid,
        spreadPct: Number((((halfSpread * 2) / mid) * 100).toFixed(2)),
        volume: 450,
        openInterest: 2400,
        ivPct,
        expirationDate: expDate,
        dte: params.dte,
        sourceName: "Black-Scholes Model Estimate (offline/demo chain)",
      };
      if (optionType === "call") calls.push(contract);
      else puts.push(contract);
    }
  }

  return {
    symbol: params.symbol.toUpperCase(),
    spotPrice: Number(params.spotPrice.toFixed(2)),
    expirationDate: expDate,
    dte: params.dte,
    atmIvPct: params.atmIvPct,
    ivHistory: getIvHistorySummary(params.symbol, params.atmIvPct),
    calls,
    puts,
    isModelEstimatedChain: true,
    sourceName: "Black-Scholes Model Estimate",
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(params.symbol)}/options`,
    fetchedAtUtc: now.toISOString(),
  };
}

/**
 * Fetches live option chain for `symbol` via `yahoo-finance2` within [minDte, maxDte],
 * avoiding expirations spanning an upcoming earnings date when `avoidEarningsBeforeDate` is known.
 */
export async function fetchLiveOptionChain(params: {
  symbol: string;
  minDte: number;
  maxDte: number;
  targetDte?: number;
  avoidEarningsDate?: string | null;
  vixLevel?: number | null;
  fallbackSpotPrice?: number | null;
  fallbackIvPct?: number | null;
}): Promise<OptionChainSnapshot> {
  const upper = params.symbol.toUpperCase();
  const sourceUrl = `https://finance.yahoo.com/quote/${encodeURIComponent(upper)}/options`;

  if (getAppMode().mode === "DEMO") {
    return buildEstimatedOptionChainSnapshot({
      symbol: upper,
      spotPrice: params.fallbackSpotPrice ?? 500,
      dte: params.targetDte ?? Math.round((params.minDte + params.maxDte) / 2),
      atmIvPct: params.fallbackIvPct ?? 20,
    });
  }

  try {
    const initialRaw = await yahooClient.options(upper, {}, { validateResult: false });
    const initial = YahooOptionsResponseSchema.parse(initialRaw);
    const todayIso = new Date().toISOString().slice(0, 10);
    const targetDte = params.targetDte ?? Math.round((params.minDte + params.maxDte) / 2);

    const candidateExps = initial.expirationDates
      .map((d) => {
        const iso = toIsoDay(d);
        return {
          raw: d,
          iso,
          dte: daysBetweenIso(todayIso, iso),
        };
      })
      .filter((e) => e.dte >= Math.max(OPTIONS_GUARDRAILS.minDte, params.minDte))
      .filter((e) => e.dte <= params.maxDte)
      .filter((e) => {
        if (!params.avoidEarningsDate) return true;
        // Skip option expiration if earnings falls strictly before or on expiration inside our window
        return !(params.avoidEarningsDate >= todayIso && params.avoidEarningsDate <= e.iso);
      })
      .sort((a, b) => Math.abs(a.dte - targetDte) - Math.abs(b.dte - targetDte));

    const chosenExp =
      candidateExps[0] ??
      initial.expirationDates
        .map((d) => {
          const iso = toIsoDay(d);
          return { raw: d, iso, dte: daysBetweenIso(todayIso, iso) };
        })
        .filter((e) => e.dte >= OPTIONS_GUARDRAILS.minDte)
        .sort((a, b) => Math.abs(a.dte - targetDte) - Math.abs(b.dte - targetDte))[0];

    let chainPayload = initial;
    if (chosenExp) {
      const firstIso = initial.options[0] ? toIsoDay(initial.options[0].expirationDate) : null;
      if (firstIso !== chosenExp.iso) {
        const expEpochSec = Math.floor(Date.parse(`${chosenExp.iso}T00:00:00Z`) / 1000);
        const fetchedExp = await yahooClient.options(
          upper,
          { date: new Date(expEpochSec * 1000) },
          { validateResult: false }
        );
        chainPayload = YahooOptionsResponseSchema.parse(fetchedExp);
      }
    }

    const slice = chainPayload.options[0];
    const spot =
      chainPayload.quote?.regularMarketPrice ??
      initial.quote?.regularMarketPrice ??
      params.fallbackSpotPrice ??
      0;

    if (!slice || spot <= 0) {
      throw new Error(`No option quotes returned for ${upper}`);
    }

    const expIso = toIsoDay(slice.expirationDate);
    const dte = Math.max(2, daysBetweenIso(todayIso, expIso));
    const relaxedForHedge = params.minDte >= 90;

    let calls = filterLiquidOptionContracts({
      rawContracts: slice.calls,
      optionType: "call",
      expirationDate: expIso,
      dte,
      sourceName: "Yahoo Finance Options",
      relaxedForHedge,
    });
    let puts = filterLiquidOptionContracts({
      rawContracts: slice.puts,
      optionType: "put",
      expirationDate: expIso,
      dte,
      sourceName: "Yahoo Finance Options",
      relaxedForHedge,
    });

    // If strict filter dropped everything due to weekend/after-hours 0 daily volume, relax volume check once
    if (calls.length < 3 || puts.length < 3) {
      calls = filterLiquidOptionContracts({
        rawContracts: slice.calls,
        optionType: "call",
        expirationDate: expIso,
        dte,
        sourceName: "Yahoo Finance Options",
        relaxedForHedge: true,
      });
      puts = filterLiquidOptionContracts({
        rawContracts: slice.puts,
        optionType: "put",
        expirationDate: expIso,
        dte,
        sourceName: "Yahoo Finance Options",
        relaxedForHedge: true,
      });
    }

    // Extract clean ATM IV from the closest call/put strikes with realistic bid/ask & IV
    const nearAtm = [...calls, ...puts]
      .filter((c) => Math.abs(c.strike - spot) / spot <= 0.04)
      .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot));

    const atmIvPct =
      nearAtm.length > 0
        ? Number(
            (
              nearAtm.slice(0, 4).reduce((s, c) => s + c.ivPct, 0) / Math.min(4, nearAtm.length)
            ).toFixed(2)
          )
        : (params.fallbackIvPct ?? null);

    if (atmIvPct !== null) {
      archiveAtmIvSnapshot({
        symbol: upper,
        asOfDate: todayIso,
        spotPrice: spot,
        atmIvPct,
        vixLevel: params.vixLevel ?? null,
        sourceName: "Yahoo Finance Options",
      });
    }

    if (calls.length === 0 && puts.length === 0) {
      return buildEstimatedOptionChainSnapshot({
        symbol: upper,
        spotPrice: spot,
        dte,
        atmIvPct: atmIvPct ?? params.fallbackIvPct ?? 24,
      });
    }

    return {
      symbol: upper,
      spotPrice: Number(spot.toFixed(2)),
      expirationDate: expIso,
      dte,
      atmIvPct,
      ivHistory: getIvHistorySummary(upper, atmIvPct),
      calls,
      puts,
      isModelEstimatedChain: false,
      sourceName: "Yahoo Finance Options",
      sourceUrl,
      fetchedAtUtc: new Date().toISOString(),
    };
  } catch {
    return buildEstimatedOptionChainSnapshot({
      symbol: upper,
      spotPrice: params.fallbackSpotPrice ?? 150,
      dte: params.targetDte ?? Math.round((params.minDte + params.maxDte) / 2),
      atmIvPct: params.fallbackIvPct ?? 24,
    });
  }
}

export function loadStoredIvHistoryPoints(symbol: string, limit = 60) {
  if (getAppMode().mode === "DEMO") return [];
  try {
    return getDb()
      .select()
      .from(schema.ivHistory)
      .where(eq(schema.ivHistory.symbol, symbol.toUpperCase()))
      .orderBy(asc(schema.ivHistory.asOfDate))
      .limit(limit)
      .all();
  } catch {
    return [];
  }
}
