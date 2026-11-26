import { SERIES_MAP, SPDR_SECTOR_SYMBOLS } from "@/config/series-catalog";
import type { NormalizedPoint, NormalizedSeriesPayload } from "@/lib/providers/types";

export interface SeriesPointInput {
  observedAt: string;
  value: number;
}

function buildPayload(seriesId: string, points: NormalizedPoint[]): NormalizedSeriesPayload | null {
  const meta = SERIES_MAP.get(seriesId);
  if (!meta) return null;
  const filtered = points.filter(
    (p) =>
      Number.isFinite(p.value) && p.value >= meta.sanityRange.min && p.value <= meta.sanityRange.max
  );
  if (filtered.length === 0) return null;
  return {
    seriesId: meta.seriesId,
    provider: meta.provider,
    externalId: meta.externalId,
    name: meta.name,
    category: meta.category,
    unit: meta.unit,
    frequency: meta.frequency,
    sourceName: meta.sourceName,
    sourceUrl: meta.sourceUrl,
    isDelayed: meta.isDelayed,
    lastVerifiedAt: meta.lastVerifiedAt,
    points: filtered,
  };
}

/**
 * Align two daily series by matching date and computing an elementwise operation.
 * Uses the latest known value of series B on or before series A's date when calendars differ slightly.
 */
function alignAndCompute(
  seriesA: SeriesPointInput[],
  seriesB: SeriesPointInput[],
  fn: (a: number, b: number) => number | null
): NormalizedPoint[] {
  if (seriesA.length === 0 || seriesB.length === 0) return [];
  const sortedA = [...seriesA].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const sortedB = [...seriesB].sort((a, b) => a.observedAt.localeCompare(b.observedAt));

  const out: NormalizedPoint[] = [];
  let bIdx = 0;

  for (const aPt of sortedA) {
    while (bIdx + 1 < sortedB.length && sortedB[bIdx + 1]!.observedAt <= aPt.observedAt) {
      bIdx += 1;
    }
    const bPt = sortedB[bIdx];
    if (!bPt || bPt.observedAt > aPt.observedAt) continue;
    const val = fn(aPt.value, bPt.value);
    if (val === null || !Number.isFinite(val)) continue;
    out.push({
      observedAt: aPt.observedAt,
      value: Math.round(val * 10_000) / 10_000,
      rawUnit: "derived",
    });
  }
  return out;
}

/** Compute % distance from rolling N-day simple moving average. */
export function computeDistanceFromSma(
  points: SeriesPointInput[],
  windowSize = 200
): NormalizedPoint[] {
  const sorted = [...points].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  if (sorted.length < windowSize) return [];

  const out: NormalizedPoint[] = [];
  let runningSum = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    runningSum += sorted[i]!.value;
    if (i >= windowSize) {
      runningSum -= sorted[i - windowSize]!.value;
    }
    if (i >= windowSize - 1) {
      const sma = runningSum / windowSize;
      if (sma > 0) {
        const pctDiff = ((sorted[i]!.value - sma) / sma) * 100;
        out.push({
          observedAt: sorted[i]!.observedAt,
          value: Math.round(pctDiff * 100) / 100,
          rawUnit: "%",
        });
      }
    }
  }
  return out;
}

/** Compute year-over-year % change for monthly price index series (e.g., CPI, Core PCE). */
export function computeMonthlyYoY(points: SeriesPointInput[]): NormalizedPoint[] {
  const sorted = [...points].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  if (sorted.length < 13) return [];

  const byYm = new Map<string, number>();
  for (const pt of sorted) {
    byYm.set(pt.observedAt.slice(0, 7), pt.value);
  }

  const out: NormalizedPoint[] = [];
  for (const pt of sorted) {
    const year = Number(pt.observedAt.slice(0, 4));
    const month = pt.observedAt.slice(5, 7);
    const prevKey = `${year - 1}-${month}`;
    const prevVal = byYm.get(prevKey);
    if (prevVal && prevVal > 0) {
      const yoy = ((pt.value - prevVal) / prevVal) * 100;
      out.push({
        observedAt: pt.observedAt,
        value: Math.round(yoy * 100) / 100,
        rawUnit: "%",
      });
    }
  }
  return out;
}

/**
 * Estimate daily Shiller CAPE nowcast per SPEC.md 2.3 & 2.17:
 * today's CAPE = last official Shiller CAPE * (S&P now / Shiller S&P price for that exact CAPE month).
 * Aligning on the exact latest official CAPE month avoids mismatches when Shiller publishes a provisional price month without CAPE.
 */
export function computeCapeNowcast(
  shillerCape: SeriesPointInput[],
  shillerSpPrice: SeriesPointInput[],
  dailySpx: SeriesPointInput[]
): NormalizedPoint[] {
  if (shillerCape.length === 0 || shillerSpPrice.length === 0 || dailySpx.length === 0) return [];
  const sortedCape = [...shillerCape].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const spByYm = new Map(
    [...shillerSpPrice]
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt))
      .map((p) => [p.observedAt.slice(0, 7), p])
  );

  // Pick the newest official CAPE observation that also has a matching Shiller price base.
  let baseCape: SeriesPointInput | undefined;
  let baseSp: SeriesPointInput | undefined;
  for (let i = sortedCape.length - 1; i >= 0; i -= 1) {
    const capePt = sortedCape[i]!;
    const matchedSp = spByYm.get(capePt.observedAt.slice(0, 7));
    if (matchedSp && matchedSp.value > 0) {
      baseCape = capePt;
      baseSp = matchedSp;
      break;
    }
  }
  if (!baseCape || !baseSp) return [];

  const recentSpx = [...dailySpx]
    .sort((a, b) => a.observedAt.localeCompare(b.observedAt))
    .slice(-120);

  return recentSpx.map((pt) => ({
    observedAt: pt.observedAt,
    value: Math.round(baseCape.value * (pt.value / baseSp.value) * 100) / 100,
    rawUnit: "x",
  }));
}

export function computeAllDerivedPayloads(
  seriesStore: Map<string, SeriesPointInput[]>,
  manualForwardPe?: { value: number; asOfDate: string } | null
): NormalizedSeriesPayload[] {
  const results: NormalizedSeriesPayload[] = [];
  const get = (id: string) => seriesStore.get(id) ?? [];

  const add = (id: string, points: NormalizedPoint[]) => {
    const p = buildPayload(id, points);
    if (p) results.push(p);
  };

  // 1. Shiller CAPE Nowcast (Estimate)
  add(
    "derived:CAPE_NOWCAST",
    computeCapeNowcast(get("shiller:CAPE"), get("shiller:SP_PRICE"), get("yahoo:^GSPC"))
  );

  // 2. VIX / VIX3M Term Structure Ratio
  add(
    "derived:VIX_TERM_RATIO",
    alignAndCompute(get("cboe:VIX"), get("cboe:VIX3M"), (vix, vix3m) =>
      vix3m > 0 ? vix / vix3m : null
    ).slice(-365)
  );

  // 3. HYG / LQD Ratio
  add(
    "derived:HYG_LQD_RATIO",
    alignAndCompute(get("yahoo:HYG"), get("yahoo:LQD"), (hyg, lqd) =>
      lqd > 0 ? hyg / lqd : null
    ).slice(-365)
  );

  // 4. Copper / Gold Ratio (scaled x1000)
  add(
    "derived:COPPER_GOLD_RATIO",
    alignAndCompute(get("yahoo:HG=F"), get("yahoo:GC=F"), (hg, gc) =>
      gc > 0 ? (hg / gc) * 1000 : null
    ).slice(-365)
  );

  // 5. Distance from 200-DMA (^GSPC & QQQ)
  add("derived:SPX_VS_200D", computeDistanceFromSma(get("yahoo:^GSPC"), 200).slice(-365));
  add("derived:QQQ_VS_200D", computeDistanceFromSma(get("yahoo:QQQ"), 200).slice(-365));

  // 6. Breadth Ratios (RSP/SPY, IWM/SPY)
  add(
    "derived:RSP_SPY_RATIO",
    alignAndCompute(get("yahoo:RSP"), get("yahoo:SPY"), (rsp, spy) =>
      spy > 0 ? rsp / spy : null
    ).slice(-365)
  );
  add(
    "derived:IWM_SPY_RATIO",
    alignAndCompute(get("yahoo:IWM"), get("yahoo:SPY"), (iwm, spy) =>
      spy > 0 ? iwm / spy : null
    ).slice(-365)
  );

  // 7. Count of 11 SPDR Sector ETFs above 200-day SMA
  const sectorSignals = SPDR_SECTOR_SYMBOLS.map((sym) =>
    computeDistanceFromSma(get(`yahoo:${sym}`), 200)
  );
  if (sectorSignals.every((arr) => arr.length > 0)) {
    const countMap = new Map<string, number>();
    for (const arr of sectorSignals) {
      for (const pt of arr) {
        const prev = countMap.get(pt.observedAt) ?? 0;
        countMap.set(pt.observedAt, prev + (pt.value > 0 ? 1 : 0));
      }
    }
    const counts: NormalizedPoint[] = Array.from(countMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-260)
      .map(([observedAt, value]) => ({ observedAt, value, rawUnit: "count" }));
    add("derived:SECTORS_ABOVE_200D", counts);
  }

  // 8. HY minus IG Spread Gap (FRED bps)
  add(
    "derived:HY_IG_GAP",
    alignAndCompute(get("fred:BAMLH0A0HYM2"), get("fred:BAMLC0A0CM"), (hy, ig) => hy - ig).slice(
      -500
    )
  );

  // 9. Fed Net Liquidity = WALCL - WTREGEN - RRPONTSYD (all already normalized to USD B)
  const walclMinusTga = alignAndCompute(
    get("fred:WALCL"),
    get("fred:WTREGEN"),
    (w, tga) => w - tga
  );
  add(
    "derived:NET_LIQUIDITY",
    alignAndCompute(walclMinusTga, get("fred:RRPONTSYD"), (wt, rrp) => wt - rrp).slice(-365)
  );

  // 10. Inflation YoY (CPI & Core PCE)
  add("derived:CPI_YOY", computeMonthlyYoY(get("fred:CPIAUCSL")).slice(-120));
  add("derived:CORE_PCE_YOY", computeMonthlyYoY(get("fred:PCEPILFE")).slice(-120));

  // 11. Equity Risk Premium = (100 / Forward P/E) - 10Y Treasury Yield
  // Uses manual Forward P/E if entered; otherwise falls back to live SPY Trailing P/E proxy.
  const spyTrailingPe = get("yahoo:SPY_TRAILING_PE").at(-1)?.value ?? null;
  const effectivePe =
    manualForwardPe && manualForwardPe.value > 0 ? manualForwardPe.value : spyTrailingPe;

  if (effectivePe && effectivePe > 0) {
    const earningsYieldPct = 100 / effectivePe;
    const tenYear = get("fred:DGS10").length > 0 ? get("fred:DGS10") : get("yahoo:^TNX");
    const erpPoints = tenYear.slice(-120).map((pt) => ({
      observedAt: pt.observedAt,
      value: Math.round((earningsYieldPct - pt.value) * 100) / 100,
      rawUnit: "%",
    }));
    add("derived:EQUITY_RISK_PREMIUM", erpPoints);
  }

  return results;
}
