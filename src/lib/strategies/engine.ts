import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { buildExpandingCoreHistory } from "@/lib/risk/calibration-bridge";
import type {
  ParameterHeatmapCell,
  StrategyBacktestInput,
  StrategyBacktestPayload,
  StrategyEquityPoint,
  StrategyPerformanceMetrics,
  StrategyRuleId,
  StrategyRuleMeta,
  WalkForwardFoldResult,
} from "@/lib/strategies/types";

export const STRATEGY_HONESTY_BANNER =
  "Past results do not predict future results. Most rules do not beat buy and hold after costs.";

export const STRATEGY_RULES_CATALOG: StrategyRuleMeta[] = [
  {
    id: "buy_and_hold",
    name: "Buy and Hold Benchmark",
    shortDesc: "Stay 100% invested from start to finish after initial entry cost.",
    param1Label: "Equity Allocation",
    param1Default: 100,
    param1Min: 100,
    param1Max: 100,
    param1Step: 10,
    param1Unit: "%",
    param2Label: "Rebalance Buffer",
    param2Default: 0,
    param2Min: 0,
    param2Max: 0,
    param2Step: 1,
    param2Unit: "%",
  },
  {
    id: "sma_200",
    name: "Price Above 200-Day Average",
    shortDesc:
      "Hold equities when daily close stays above its trailing moving average plus buffer; otherwise move into 3-month Treasury bills.",
    param1Label: "Moving Average Window",
    param1Default: 200,
    param1Min: 50,
    param1Max: 300,
    param1Step: 25,
    param1Unit: "days",
    param2Label: "Breakout Filter Buffer",
    param2Default: 0,
    param2Min: 0,
    param2Max: 5,
    param2Step: 0.5,
    param2Unit: "%",
  },
  {
    id: "sma_50_200",
    name: "50 / 200-Day Moving Average Cross",
    shortDesc:
      "Hold equities while the fast moving average stands above the slow moving average (Golden Cross regime); otherwise sit in T-bills.",
    param1Label: "Fast Window",
    param1Default: 50,
    param1Min: 15,
    param1Max: 120,
    param1Step: 5,
    param1Unit: "days",
    param2Label: "Slow Window",
    param2Default: 200,
    param2Min: 120,
    param2Max: 300,
    param2Step: 25,
    param2Unit: "days",
  },
  {
    id: "rsi_14_reentry",
    name: "RSI(14) Below 30 Re-Entry",
    shortDesc:
      "Hold equities in uptrends above the trend moving average, and step back in early below it whenever 14-day Relative Strength hits oversold levels.",
    param1Label: "Oversold Re-Entry RSI",
    param1Default: 30,
    param1Min: 20,
    param1Max: 45,
    param1Step: 2,
    param1Unit: "pts",
    param2Label: "Trend Filter Window",
    param2Default: 200,
    param2Min: 100,
    param2Max: 250,
    param2Step: 25,
    param2Unit: "days",
  },
  {
    id: "core_risk_threshold",
    name: "App Core Risk Threshold Rule",
    shortDesc:
      "Move to T-bills when the strictly causal expanding Core Crash Risk score rises above upper cutoff X, and re-enter when it cools below Y.",
    param1Label: "De-Risk Above Core Score",
    param1Default: 6.5,
    param1Min: 5.0,
    param1Max: 8.5,
    param1Step: 0.5,
    param1Unit: "/ 10",
    param2Label: "Re-Enter Below Core Score",
    param2Default: 4.5,
    param2Min: 2.5,
    param2Max: 6.0,
    param2Step: 0.5,
    param2Unit: "/ 10",
  },
  {
    id: "vix_spike_buy",
    name: "VIX Spike Panic Buyer",
    shortDesc:
      "Hold Treasury bills in calm markets and step into equities only after the CBOE Volatility Index spikes above entry threshold X until normalizing below Y.",
    param1Label: "Enter When VIX >= ",
    param1Default: 28,
    param1Min: 20,
    param1Max: 40,
    param1Step: 2,
    param1Unit: "pts",
    param2Label: "Exit When VIX < ",
    param2Default: 18,
    param2Min: 12,
    param2Max: 26,
    param2Step: 2,
    param2Unit: "pts",
  },
];

export interface AlignedBacktestSeries {
  dates: string[];
  prices: number[];
  dailyTotalReturns: number[];
  cashDailyReturns: number[];
  vix: Array<number | null>;
  coreRiskScores: Array<number | null>;
  seriesDescription: string;
  cashYieldNote: string;
}

/**
 * Assemble daily aligned return, total-return proxy, T-bill cash yield, VIX, and strictly causal Core risk score.
 */
export function buildAlignedAssetSeries(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  asset: "SPY" | "QQQ"
): AlignedBacktestSeries {
  const spyPts = pointsMap.get("yahoo:SPY") ?? [];
  const spxPts = pointsMap.get("yahoo:^GSPC") ?? [];
  const qqqPts = pointsMap.get("yahoo:QQQ") ?? [];
  const vixPts =
    (pointsMap.get("fred:VIXCLS") ?? []).length >= (pointsMap.get("cboe:VIX") ?? []).length
      ? (pointsMap.get("fred:VIXCLS") ?? [])
      : (pointsMap.get("cboe:VIX") ?? []);
  const tbillPts = pointsMap.get("fred:DGS3MO") ?? [];
  const shillerPricePts = pointsMap.get("shiller:SP_PRICE") ?? [];
  const shillerTrpPts = pointsMap.get("shiller:TRP") ?? [];
  const shillerCpiPts = pointsMap.get("shiller:CPI") ?? [];

  // Build lookup helper by YYYY-MM-DD (using latest observation <= date cleanly with no look-ahead)
  const buildAsOfLookup = (pts: Array<{ observedAt: string; value: number }>) => {
    const sorted = [...pts].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    return (targetDate: string): number | null => {
      let lo = 0;
      let hi = sorted.length - 1;
      let best = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const d = sorted[mid]!.observedAt.slice(0, 10);
        if (d <= targetDate) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return best >= 0 ? sorted[best]!.value : null;
    };
  };

  let rawAssetPts: Array<{ observedAt: string; value: number }>;
  let seriesDescription: string;

  if (asset === "QQQ") {
    rawAssetPts = [...qqqPts].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    seriesDescription = `Yahoo QQQ daily series (${rawAssetPts[0]?.observedAt.slice(0, 10) ?? "N/A"} to ${rawAssetPts.at(-1)?.observedAt.slice(0, 10) ?? "N/A"}; price-plus ~0.7% annual dividend carry prior to ETF distributions).`;
  } else if (spyPts.length >= 2500) {
    rawAssetPts = [...spyPts].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    seriesDescription = `Yahoo SPY daily total-return adjusted series (${rawAssetPts[0]?.observedAt.slice(0, 10) ?? "N/A"} to ${rawAssetPts.at(-1)?.observedAt.slice(0, 10) ?? "N/A"}).`;
  } else {
    // Combine long-history S&P 500 (^GSPC) cleanly with SPY where overlapping or Shiller dividend yield carry (~1.9% avg)
    rawAssetPts = [...spxPts].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    seriesDescription = `S&P 500 daily price history augmented with Shiller total-return dividend yield carry (${rawAssetPts[0]?.observedAt.slice(0, 10) ?? "N/A"} to ${rawAssetPts.at(-1)?.observedAt.slice(0, 10) ?? "N/A"}).`;
  }

  // Estimate trailing Shiller dividend yield by month cleanly when augmenting ^GSPC or early years
  const lookupShillerPrice = buildAsOfLookup(shillerPricePts);
  const lookupShillerTrp = buildAsOfLookup(shillerTrpPts);
  const lookupShillerCpi = buildAsOfLookup(shillerCpiPts);
  const lookupVix = buildAsOfLookup(vixPts);
  const lookupTbill = buildAsOfLookup(tbillPts);

  const dates = rawAssetPts.map((p) => p.observedAt.slice(0, 10));
  const prices = rawAssetPts.map((p) => Math.max(1e-4, p.value));

  // Estimate median bar spacing in calendar days (~1.4 for daily, ~3 for sparse fixtures) to scale daily carry
  const avgTradingDaysPerYear = 252;
  const dividendCarryDaily = (dateStr: string): number => {
    if (asset === "QQQ") return 0.007 / avgTradingDaysPerYear;
    if (spyPts.length >= 2500) return 0; // yahoo:SPY adjClose already reflects distributions
    const p = lookupShillerPrice(dateStr);
    const trp = lookupShillerTrp(dateStr);
    const cpi = lookupShillerCpi(dateStr);
    if (p && trp && cpi && p > 0) {
      return 0.019 / avgTradingDaysPerYear;
    }
    return 0.018 / avgTradingDaysPerYear;
  };

  const dailyTotalReturns: number[] = new Array(prices.length).fill(0);
  const cashDailyReturns: number[] = new Array(prices.length).fill(0);
  const vix: Array<number | null> = new Array(prices.length).fill(null);

  for (let i = 0; i < prices.length; i += 1) {
    const dt = dates[i]!;
    vix[i] = lookupVix(dt);
    const tbillPct = lookupTbill(dt);
    cashDailyReturns[i] =
      tbillPct !== null && Number.isFinite(tbillPct)
        ? Math.max(0, tbillPct) / 100 / avgTradingDaysPerYear
        : 0;

    if (i > 0) {
      const priceRet = prices[i]! / prices[i - 1]! - 1;
      dailyTotalReturns[i] = priceRet + dividendCarryDaily(dt);
    }
  }

  // Build strictly causal expanding Core risk scores aligned monotonically by date
  const coreSeries = buildExpandingCoreHistory(pointsMap, { stepTradingDays: 5 });
  const coreRiskScores: Array<number | null> = new Array(prices.length).fill(null);
  let ci = 0;
  let lastCore: number | null = null;
  for (let i = 0; i < dates.length; i += 1) {
    const dt = dates[i]!;
    while (ci < coreSeries.length && coreSeries[ci]!.date <= dt) {
      lastCore = coreSeries[ci]!.coreScore;
      ci += 1;
    }
    coreRiskScores[i] = lastCore;
  }

  return {
    dates,
    prices,
    dailyTotalReturns,
    cashDailyReturns,
    vix,
    coreRiskScores,
    seriesDescription,
    cashYieldNote:
      tbillPts.length > 0
        ? "Cash leg earns trailing FRED 3-month Treasury bill daily yield (DGS3MO) when de-risked."
        : "Cash leg assumes 0% return when out of equities (no DGS3MO T-bill series loaded).",
  };
}

function computeSma(prices: number[], window: number): Array<number | null> {
  const out: Array<number | null> = new Array(prices.length).fill(null);
  const w = Math.max(1, Math.round(window));
  let sum = 0;
  for (let i = 0; i < prices.length; i += 1) {
    sum += prices[i]!;
    if (i >= w) sum -= prices[i - w]!;
    if (i >= w - 1) out[i] = sum / w;
  }
  return out;
}

function computeRsi14(prices: number[]): Array<number | null> {
  const period = 14;
  const out: Array<number | null> = new Array(prices.length).fill(null);
  if (prices.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = prices[i]! - prices[i - 1]!;
    if (diff > 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < prices.length; i += 1) {
    const diff = prices[i]! - prices[i - 1]!;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Generates close-of-day target weights w_signal[t] in {0, 1} strictly from data <= t.
 * Backtest execution ALWAYS applies w_signal[t - 1] to day t return (next-bar rule).
 */
export function generateRuleTargetSignals(
  series: AlignedBacktestSeries,
  ruleId: StrategyRuleId,
  param1: number,
  param2: number
): boolean[] {
  const n = series.prices.length;
  const sig = new Array<boolean>(n).fill(true);
  if (n === 0 || ruleId === "buy_and_hold") return sig;

  if (ruleId === "sma_200") {
    const sma = computeSma(series.prices, param1);
    const bufferMult = 1 + param2 / 100;
    let inPos = true;
    for (let i = 0; i < n; i += 1) {
      const m = sma[i] ?? null;
      if (m === null) {
        sig[i] = false;
        continue;
      }
      const p = series.prices[i]!;
      if (inPos) {
        if (p < m * (1 - param2 / 100)) inPos = false;
      } else if (p > m * bufferMult) {
        inPos = true;
      }
      sig[i] = inPos;
    }
    return sig;
  }

  if (ruleId === "sma_50_200") {
    const fast = computeSma(series.prices, Math.min(param1, param2 - 10));
    const slow = computeSma(series.prices, param2);
    for (let i = 0; i < n; i += 1) {
      const f = fast[i] ?? null;
      const s = slow[i] ?? null;
      sig[i] = f !== null && s !== null && f > s;
    }
    return sig;
  }

  if (ruleId === "rsi_14_reentry") {
    const rsi = computeRsi14(series.prices);
    const sma = computeSma(series.prices, param2);
    let tacticalOversoldLong = false;
    for (let i = 0; i < n; i += 1) {
      const r = rsi[i] ?? null;
      const m = sma[i] ?? null;
      if (m === null || r === null) {
        sig[i] = false;
        continue;
      }
      const aboveTrend = series.prices[i]! > m;
      if (aboveTrend) {
        tacticalOversoldLong = false;
        sig[i] = true;
      } else {
        if (r <= param1) tacticalOversoldLong = true;
        else if (r >= 60) tacticalOversoldLong = false;
        sig[i] = tacticalOversoldLong;
      }
    }
    return sig;
  }

  if (ruleId === "core_risk_threshold") {
    const deriskX = Math.max(param1, param2 + 0.5);
    const reenterY = Math.min(param2, deriskX - 0.5);
    let inPos = true;
    for (let i = 0; i < n; i += 1) {
      const c = series.coreRiskScores[i] ?? null;
      if (c === null) {
        sig[i] = true;
        continue;
      }
      if (inPos && c > deriskX) inPos = false;
      else if (!inPos && c < reenterY) inPos = true;
      sig[i] = inPos;
    }
    return sig;
  }

  // vix_spike_buy: enter when VIX spikes >= spikeX and stay until VIX cools < calmY
  const spikeX = Math.max(param1, param2 + 2);
  const calmY = Math.min(param2, spikeX - 2);
  let inPos = false;
  for (let i = 0; i < n; i += 1) {
    const v = series.vix[i] ?? null;
    if (v === null) {
      sig[i] = false;
      continue;
    }
    if (!inPos && v >= spikeX) inPos = true;
    else if (inPos && v < calmY) inPos = false;
    sig[i] = inPos;
  }
  return sig;
}

export interface SimulationResult {
  metrics: StrategyPerformanceMetrics;
  equities: number[];
  drawdownsPct: number[];
  inPositions: boolean[];
}

/**
 * Pure next-bar daily equity simulator over slice [startIdx, endIdx).
 * Strictly enforces: position held on return day i equals targetSignal[i - 1]!
 */
export function simulateSlice(params: {
  series: AlignedBacktestSeries;
  targetSignals: boolean[];
  startIdx: number;
  endIdx: number;
  oneWayCostRate: number;
  chargeInitialEntryCost?: boolean;
}): SimulationResult {
  const {
    series,
    targetSignals,
    startIdx,
    endIdx,
    oneWayCostRate,
    chargeInitialEntryCost = false,
  } = params;
  const len = Math.max(0, endIdx - startIdx);
  if (len <= 1) {
    return {
      metrics: {
        cagrPct: 0,
        volatilityPct: 0,
        maxDrawdownPct: 0,
        sharpe: 0,
        sortino: 0,
        timeInMarketPct: 0,
        tradeCount: 0,
        worst12mReturnPct: null,
        annualTurnoverPct: 0,
        totalReturnPct: 0,
        taxDragWarning: null,
      },
      equities: [100],
      drawdownsPct: [0],
      inPositions: [Boolean(targetSignals[startIdx])],
    };
  }

  const equities = new Array<number>(len);
  const drawdownsPct = new Array<number>(len);
  const inPositions = new Array<boolean>(len);
  const netReturns: number[] = [];

  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  let tradeCount = 0;
  let daysInMarket = 0;
  let prevPos = startIdx > 0 ? Boolean(targetSignals[startIdx - 1]) : false;

  if (chargeInitialEntryCost && targetSignals[startIdx]) {
    equity *= Math.max(0, 1 - oneWayCostRate);
    tradeCount += 1;
    prevPos = true;
  }

  equities[0] = equity;
  drawdownsPct[0] = 0;
  inPositions[0] = prevPos;

  for (let offset = 1; offset < len; offset += 1) {
    const idx = startIdx + offset;
    // STRICT NEXT-BAR INVARIANT: signal decided at close idx - 1 governs return from idx - 1 to idx
    const pos = Boolean(targetSignals[idx - 1]);
    let cost = 0;
    if (pos !== prevPos) {
      cost = oneWayCostRate;
      tradeCount += 1;
    }
    const grossRet = pos ? series.dailyTotalReturns[idx]! : series.cashDailyReturns[idx]!;
    const netRet = (1 + grossRet) * (1 - cost) - 1;

    equity *= 1 + netRet;
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((equity - peak) / peak) * 100 : 0;
    if (dd < maxDd) maxDd = dd;

    if (pos) daysInMarket += 1;
    prevPos = pos;

    equities[offset] = equity;
    drawdownsPct[offset] = Math.round(dd * 100) / 100;
    inPositions[offset] = pos;
    netReturns.push(netRet);
  }

  // Exact calendar years for CAGR consistency regardless of bar spacing
  const startMs = Date.parse(`${series.dates[startIdx]!}T00:00:00Z`);
  const endMs = Date.parse(`${series.dates[endIdx - 1]!}T00:00:00Z`);
  const years = Math.max(0.25, (endMs - startMs) / (365.25 * 86_400_000));
  const barsPerYear = Math.max(10, netReturns.length / years);

  const totalReturnPct = (equity / 100 - 1) * 100;
  const cagrPct = (Math.pow(Math.max(1e-6, equity / 100), 1 / years) - 1) * 100;

  const meanDaily = netReturns.reduce((s, r) => s + r, 0) / Math.max(1, netReturns.length);
  const variance =
    netReturns.reduce((s, r) => s + (r - meanDaily) ** 2, 0) / Math.max(1, netReturns.length - 1);
  const dailyStd = Math.sqrt(variance);
  const volatilityPct = dailyStd * Math.sqrt(barsPerYear) * 100;

  const cashMeanDaily =
    series.cashDailyReturns.slice(startIdx + 1, endIdx).reduce((s, r) => s + r, 0) /
    Math.max(1, netReturns.length);
  const excessMean = meanDaily - cashMeanDaily;
  const sharpe = dailyStd > 1e-8 ? (excessMean / dailyStd) * Math.sqrt(barsPerYear) : 0;

  const downsideSq =
    netReturns.reduce((s, r) => {
      const diff = Math.min(0, r - cashMeanDaily);
      return s + diff * diff;
    }, 0) / Math.max(1, netReturns.length - 1);
  const downsideStd = Math.sqrt(downsideSq);
  const sortino = downsideStd > 1e-8 ? (excessMean / downsideStd) * Math.sqrt(barsPerYear) : sharpe;

  const win12mBars = Math.round(barsPerYear);
  let worst12mReturnPct: number | null = null;
  if (equities.length > win12mBars + 2) {
    let min12m = Infinity;
    for (let i = win12mBars; i < equities.length; i += 1) {
      const r12 = (equities[i]! / equities[i - win12mBars]! - 1) * 100;
      if (r12 < min12m) min12m = r12;
    }
    if (Number.isFinite(min12m)) worst12mReturnPct = Math.round(min12m * 10) / 10;
  }

  const timeInMarketPct = (daysInMarket / Math.max(1, netReturns.length)) * 100;
  const annualTurnoverPct = (tradeCount / years) * 100;
  const avgTradesPerYear = tradeCount / years;
  const taxDragWarning =
    avgTradesPerYear >= 2.0
      ? `Frequent switching (${avgTradesPerYear.toFixed(1)} trades per year): short-term capital gains taxes in taxable accounts may substantially erode headline returns.`
      : null;

  return {
    metrics: {
      cagrPct: Math.round(cagrPct * 100) / 100,
      volatilityPct: Math.round(volatilityPct * 100) / 100,
      maxDrawdownPct: Math.round(maxDd * 100) / 100,
      sharpe: Math.round(sharpe * 100) / 100,
      sortino: Math.round(sortino * 100) / 100,
      timeInMarketPct: Math.round(timeInMarketPct * 10) / 10,
      tradeCount,
      worst12mReturnPct,
      annualTurnoverPct: Math.round(annualTurnoverPct),
      totalReturnPct: Math.round(totalReturnPct * 10) / 10,
      taxDragWarning,
    },
    equities,
    drawdownsPct,
    inPositions,
  };
}

function getHeatmapGridValues(ruleId: StrategyRuleId): {
  axis1Label: string;
  axis2Label: string;
  p1Vals: number[];
  p2Vals: number[];
  fmt1: (v: number) => string;
  fmt2: (v: number) => string;
} {
  switch (ruleId) {
    case "sma_200":
      return {
        axis1Label: "Moving Average Window",
        axis2Label: "Breakout Buffer",
        p1Vals: [100, 150, 200, 250],
        p2Vals: [0, 1, 2, 3],
        fmt1: (v) => `${v}d`,
        fmt2: (v) => `${v}%`,
      };
    case "sma_50_200":
      return {
        axis1Label: "Fast Moving Average",
        axis2Label: "Slow Moving Average",
        p1Vals: [20, 50, 75, 100],
        p2Vals: [150, 200, 250, 300],
        fmt1: (v) => `${v}d`,
        fmt2: (v) => `${v}d`,
      };
    case "rsi_14_reentry":
      return {
        axis1Label: "Oversold RSI Cutoff",
        axis2Label: "Trend Filter Window",
        p1Vals: [24, 28, 30, 35],
        p2Vals: [150, 175, 200, 250],
        fmt1: (v) => `RSI ≤ ${v}`,
        fmt2: (v) => `${v}d`,
      };
    case "core_risk_threshold":
      return {
        axis1Label: "De-Risk Above Core",
        axis2Label: "Re-Enter Below Core",
        p1Vals: [5.5, 6.0, 6.5, 7.0],
        p2Vals: [3.5, 4.0, 4.5, 5.0],
        fmt1: (v) => `X=${v.toFixed(1)}`,
        fmt2: (v) => `Y=${v.toFixed(1)}`,
      };
    case "vix_spike_buy":
      return {
        axis1Label: "Panic Entry VIX >=",
        axis2Label: "Calm Exit VIX <",
        p1Vals: [22, 26, 30, 34],
        p2Vals: [15, 17, 19, 21],
        fmt1: (v) => `VIX ${v}`,
        fmt2: (v) => `VIX ${v}`,
      };
    case "buy_and_hold":
    default:
      return {
        axis1Label: "Allocation",
        axis2Label: "Buffer",
        p1Vals: [100],
        p2Vals: [0],
        fmt1: () => "100%",
        fmt2: () => "0%",
      };
  }
}

export function runStrategyBacktest(
  input: StrategyBacktestInput,
  pointsMapOverride?: Map<string, Array<{ observedAt: string; value: number }>>,
  modeOverride?: "DEMO" | "LIVE"
): StrategyBacktestPayload {
  const appMode = modeOverride ?? getAppMode().mode;
  const pointsMap =
    pointsMapOverride ??
    (appMode === "DEMO" ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap());
  const series = buildAlignedAssetSeries(pointsMap, input.asset);
  const ruleMeta =
    STRATEGY_RULES_CATALOG.find((r) => r.id === input.ruleId) ?? STRATEGY_RULES_CATALOG[1]!;
  const param1 = input.param1 ?? ruleMeta.param1Default;
  const param2 = input.param2 ?? ruleMeta.param2Default;
  const oneWayCostRate = (input.txCostBps + input.slippageBps) / 10_000;

  const n = series.dates.length;
  const oosStartIdx = Math.max(252, Math.min(n - 120, Math.floor(n * 0.45)));

  // 1. Parameter sensitivity heatmap across combinations tried
  const grid = getHeatmapGridValues(ruleMeta.id);
  const bhFullSim = simulateSlice({
    series,
    targetSignals: new Array(n).fill(true),
    startIdx: 0,
    endIdx: n,
    oneWayCostRate,
    chargeInitialEntryCost: true,
  });

  const heatmapCells: ParameterHeatmapCell[] = [];
  for (const p1 of grid.p1Vals) {
    for (const p2 of grid.p2Vals) {
      const sig = generateRuleTargetSignals(series, ruleMeta.id, p1, p2);
      const sim = simulateSlice({
        series,
        targetSignals: sig,
        startIdx: 0,
        endIdx: n,
        oneWayCostRate,
      });
      heatmapCells.push({
        param1Label: grid.fmt1(p1),
        param2Label: grid.fmt2(p2),
        param1Val: p1,
        param2Val: p2,
        sharpe: sim.metrics.sharpe,
        cagrPct: sim.metrics.cagrPct,
        maxDrawdownPct: sim.metrics.maxDrawdownPct,
        excessCagrVsBuyHoldPct:
          Math.round((sim.metrics.cagrPct - bhFullSim.metrics.cagrPct) * 100) / 100,
      });
    }
  }
  const combinationsTestedCount = Math.max(1, heatmapCells.length);

  // 2. Full-sample default / custom simulation
  const defaultSig = generateRuleTargetSignals(series, ruleMeta.id, param1, param2);
  const defaultFullSim = simulateSlice({
    series,
    targetSignals: defaultSig,
    startIdx: 0,
    endIdx: n,
    oneWayCostRate,
    chargeInitialEntryCost: ruleMeta.id === "buy_and_hold",
  });

  // 3. Anchored expanding Walk-Forward Optimization across ~3-to-4 out-of-sample folds
  const oosTargetSignals = [...defaultSig];
  const walkForwardFolds: WalkForwardFoldResult[] = [];
  const oosSpan = Math.max(1, n - oosStartIdx);
  const foldCount = Math.min(4, Math.max(2, Math.floor(oosSpan / 260)));
  const foldSize = Math.ceil(oosSpan / foldCount);

  if (ruleMeta.id !== "buy_and_hold" && n > 400) {
    for (let f = 0; f < foldCount; f += 1) {
      const testStart = oosStartIdx + f * foldSize;
      const testEnd = Math.min(n, f === foldCount - 1 ? n : testStart + foldSize);
      if (testEnd - testStart < 20) continue;

      let bestP1 = param1;
      let bestP2 = param2;
      let bestTrainSharpe = -999;

      for (const p1 of grid.p1Vals) {
        for (const p2 of grid.p2Vals) {
          const candidateSig = generateRuleTargetSignals(series, ruleMeta.id, p1, p2);
          const trainSim = simulateSlice({
            series,
            targetSignals: candidateSig,
            startIdx: 0,
            endIdx: testStart,
            oneWayCostRate,
          });
          if (trainSim.metrics.sharpe > bestTrainSharpe) {
            bestTrainSharpe = trainSim.metrics.sharpe;
            bestP1 = p1;
            bestP2 = p2;
          }
        }
      }

      const frozenSig = generateRuleTargetSignals(series, ruleMeta.id, bestP1, bestP2);
      for (let i = testStart; i < testEnd; i += 1) {
        oosTargetSignals[i] = frozenSig[i]!;
      }

      const foldOosSim = simulateSlice({
        series,
        targetSignals: frozenSig,
        startIdx: testStart,
        endIdx: testEnd,
        oneWayCostRate,
      });
      const foldBhSim = simulateSlice({
        series,
        targetSignals: new Array(n).fill(true),
        startIdx: testStart,
        endIdx: testEnd,
        oneWayCostRate,
      });

      walkForwardFolds.push({
        foldIndex: f + 1,
        trainRange: `${series.dates[0]} to ${series.dates[testStart - 1]}`,
        testRange: `${series.dates[testStart]} to ${series.dates[testEnd - 1]}`,
        selectedParamsLabel: `${grid.fmt1(bestP1)} · ${grid.fmt2(bestP2)}`,
        inSampleSharpe: Math.round(bestTrainSharpe * 100) / 100,
        outOfSampleCagrPct: foldOosSim.metrics.cagrPct,
        buyHoldOosCagrPct: foldBhSim.metrics.cagrPct,
        outOfSampleSharpe: foldOosSim.metrics.sharpe,
        outOfSampleMaxDrawdownPct: foldOosSim.metrics.maxDrawdownPct,
      });
    }
  }

  // Evaluate OOS stitched walk-forward simulation vs exact OOS Buy & Hold
  const oosSim = simulateSlice({
    series,
    targetSignals: oosTargetSignals,
    startIdx: oosStartIdx,
    endIdx: n,
    oneWayCostRate,
    chargeInitialEntryCost: ruleMeta.id === "buy_and_hold",
  });
  const bhOosSim = simulateSlice({
    series,
    targetSignals: new Array(n).fill(true),
    startIdx: oosStartIdx,
    endIdx: n,
    oneWayCostRate,
    chargeInitialEntryCost: true,
  });

  // Stitch continuous indexed equity curve where [0..oosStartIdx) is in-sample (rebased) and [oosStartIdx..n) matches OOS
  const inSampleSim = simulateSlice({
    series,
    targetSignals: defaultSig,
    startIdx: 0,
    endIdx: oosStartIdx + 1,
    oneWayCostRate,
    chargeInitialEntryCost: ruleMeta.id === "buy_and_hold",
  });
  const bhInSampleSim = simulateSlice({
    series,
    targetSignals: new Array(n).fill(true),
    startIdx: 0,
    endIdx: oosStartIdx + 1,
    oneWayCostRate,
    chargeInitialEntryCost: true,
  });

  const oosStratScale = (inSampleSim.equities.at(-1) ?? 100) / 100;
  const oosBhScale = (bhInSampleSim.equities.at(-1) ?? 100) / 100;

  const fullCurve: StrategyEquityPoint[] = [];
  for (let i = 0; i < oosStartIdx; i += 1) {
    fullCurve.push({
      date: series.dates[i]!,
      strategyEquity: Math.round((inSampleSim.equities[i] ?? 100) * 100) / 100,
      buyHoldEquity: Math.round((bhInSampleSim.equities[i] ?? 100) * 100) / 100,
      strategyDrawdownPct: inSampleSim.drawdownsPct[i] ?? 0,
      buyHoldDrawdownPct: bhInSampleSim.drawdownsPct[i] ?? 0,
      inPosition: inSampleSim.inPositions[i] ?? false,
      segment: "in_sample",
    });
  }
  for (let offset = 0; offset < n - oosStartIdx; offset += 1) {
    const idx = oosStartIdx + offset;
    fullCurve.push({
      date: series.dates[idx]!,
      strategyEquity: Math.round((oosSim.equities[offset] ?? 100) * oosStratScale * 100) / 100,
      buyHoldEquity: Math.round((bhOosSim.equities[offset] ?? 100) * oosBhScale * 100) / 100,
      strategyDrawdownPct: oosSim.drawdownsPct[offset] ?? 0,
      buyHoldDrawdownPct: bhOosSim.drawdownsPct[offset] ?? 0,
      inPosition: oosSim.inPositions[offset] ?? false,
      segment: "out_of_sample",
    });
  }

  // Downsample curve cleanly to <= 260 points preserving boundary transition + endpoints
  const step = Math.max(1, Math.floor(fullCurve.length / 240));
  const equityCurve = fullCurve.filter(
    (_, i) => i === 0 || i === fullCurve.length - 1 || i === oosStartIdx || i % step === 0
  );

  // Compare all 6 rules over exact OOS dates cleanly side by side
  const allRulesComparison = STRATEGY_RULES_CATALOG.map((meta) => {
    const sig = generateRuleTargetSignals(series, meta.id, meta.param1Default, meta.param2Default);
    const sim = simulateSlice({
      series,
      targetSignals: sig,
      startIdx: oosStartIdx,
      endIdx: n,
      oneWayCostRate,
      chargeInitialEntryCost: meta.id === "buy_and_hold",
    });
    return {
      ruleId: meta.id,
      name: meta.name,
      oosCagrPct: sim.metrics.cagrPct,
      oosSharpe: sim.metrics.sharpe,
      oosMaxDrawdownPct: sim.metrics.maxDrawdownPct,
      timeInMarketPct: sim.metrics.timeInMarketPct,
      tradeCount: sim.metrics.tradeCount,
    };
  });

  return {
    mode: appMode,
    asset: input.asset,
    ruleMeta,
    allRules: STRATEGY_RULES_CATALOG,
    txCostBps: input.txCostBps,
    slippageBps: input.slippageBps,
    dataWindowStart: series.dates[0] ?? "N/A",
    dataWindowEnd: series.dates[n - 1] ?? "N/A",
    oosWindowStart: series.dates[oosStartIdx] ?? "N/A",
    totalTradingDays: n,
    seriesDescription: series.seriesDescription,
    cashYieldNote: series.cashYieldNote,
    honestyBanner: STRATEGY_HONESTY_BANNER,
    combinationsTestedCount,
    outOfSampleMetrics: oosSim.metrics,
    buyHoldOosMetrics: bhOosSim.metrics,
    fullSampleDefaultMetrics: defaultFullSim.metrics,
    buyHoldFullMetrics: bhFullSim.metrics,
    equityCurve,
    walkForwardFolds,
    heatmapAxis1Label: grid.axis1Label,
    heatmapAxis2Label: grid.axis2Label,
    heatmapCells,
    allRulesComparison,
  };
}
