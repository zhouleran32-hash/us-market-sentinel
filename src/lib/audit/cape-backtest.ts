import type { SeriesPointInput } from "@/lib/providers/derived";

export interface CapeBacktestSampleRow {
  month: string;
  baseMonth: string;
  baseCape: number;
  actualCape: number;
  nowcastCape: number;
  errorX: number;
  absErrorPct: number;
}

export interface CapeBacktestHorizonStats {
  lagMonths: number;
  sampleCount: number;
  startMonth: string | null;
  endMonth: string | null;
  meanSignedErrorX: number;
  maeX: number;
  rmseX: number;
  medianAbsErrorX: number;
  p95AbsErrorX: number;
  maxOverestimateX: number;
  maxUnderestimateX: number;
  meanAbsPctError: number;
  p95AbsPctError: number;
  recentSamples: CapeBacktestSampleRow[];
}

export interface CapeAuditSummary {
  officialCape: number | null;
  officialMonth: string | null;
  officialSpPrice: number | null;
  liveSpx: number | null;
  liveSpxDate: string | null;
  storedNowcastCape: number | null;
  handComputedNowcastCape: number | null;
  ageMonths: number;
  lag1Backtest: CapeBacktestHorizonStats;
  lag3Backtest: CapeBacktestHorizonStats;
  lag12Backtest: CapeBacktestHorizonStats;
  status: "ok" | "warn" | "fail";
  statusReason: string;
}

function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.floor((sortedAsc.length - 1) * p)));
  return sortedAsc[idx] ?? 0;
}

export function runCapeNowcastBacktest(
  shillerCapePoints: SeriesPointInput[],
  shillerSpPoints: SeriesPointInput[],
  lagMonths = 1
): CapeBacktestHorizonStats {
  const spByYm = new Map(
    [...shillerSpPoints].filter((p) => p.value > 0).map((p) => [p.observedAt.slice(0, 7), p.value])
  );

  const aligned = [...shillerCapePoints]
    .sort((a, b) => a.observedAt.localeCompare(b.observedAt))
    .map((c) => {
      const ym = c.observedAt.slice(0, 7);
      const sp = spByYm.get(ym);
      return sp ? { ym, cape: c.capeValue ?? c.value, sp } : null;
    })
    .filter((row): row is { ym: string; cape: number; sp: number } => row !== null);

  if (aligned.length <= lagMonths) {
    return {
      lagMonths,
      sampleCount: 0,
      startMonth: null,
      endMonth: null,
      meanSignedErrorX: 0,
      maeX: 0,
      rmseX: 0,
      medianAbsErrorX: 0,
      p95AbsErrorX: 0,
      maxOverestimateX: 0,
      maxUnderestimateX: 0,
      meanAbsPctError: 0,
      p95AbsPctError: 0,
      recentSamples: [],
    };
  }

  const rows: CapeBacktestSampleRow[] = [];
  for (let i = lagMonths; i < aligned.length; i += 1) {
    const prev = aligned[i - lagMonths]!;
    const curr = aligned[i]!;
    const nowcast = prev.cape * (curr.sp / prev.sp);
    const err = nowcast - curr.cape;
    rows.push({
      month: curr.ym,
      baseMonth: prev.ym,
      baseCape: Math.round(prev.cape * 100) / 100,
      actualCape: Math.round(curr.cape * 100) / 100,
      nowcastCape: Math.round(nowcast * 100) / 100,
      errorX: Math.round(err * 1000) / 1000,
      absErrorPct: Math.round((Math.abs(err) / Math.max(0.01, curr.cape)) * 10000) / 100,
    });
  }

  const errors = rows.map((r) => r.errorX);
  const absErrors = errors.map((e) => Math.abs(e)).sort((a, b) => a - b);
  const signedSorted = [...errors].sort((a, b) => a - b);
  const absPcts = rows.map((r) => r.absErrorPct).sort((a, b) => a - b);

  const n = rows.length;
  const meanSigned = errors.reduce((s, v) => s + v, 0) / n;
  const mae = absErrors.reduce((s, v) => s + v, 0) / n;
  const rmse = Math.sqrt(errors.reduce((s, v) => s + v * v, 0) / n);
  const meanPct = absPcts.reduce((s, v) => s + v, 0) / n;

  return {
    lagMonths,
    sampleCount: n,
    startMonth: rows[0]?.month ?? null,
    endMonth: rows.at(-1)?.month ?? null,
    meanSignedErrorX: Math.round(meanSigned * 1000) / 1000,
    maeX: Math.round(mae * 1000) / 1000,
    rmseX: Math.round(rmse * 1000) / 1000,
    medianAbsErrorX: Math.round(percentile(absErrors, 0.5) * 1000) / 1000,
    p95AbsErrorX: Math.round(percentile(absErrors, 0.95) * 1000) / 1000,
    maxOverestimateX: Math.round((signedSorted.at(-1) ?? 0) * 100) / 100,
    maxUnderestimateX: Math.round((signedSorted[0] ?? 0) * 100) / 100,
    meanAbsPctError: Math.round(meanPct * 100) / 100,
    p95AbsPctError: Math.round(percentile(absPcts, 0.95) * 100) / 100,
    recentSamples: rows.slice(-6).reverse(),
  };
}

// Allow compatibility with SeriesPointInput objects without requiring capeValue prop.
declare module "@/lib/providers/derived" {
  interface SeriesPointInput {
    capeValue?: number;
  }
}

export function computeMonthsBetween(olderYmOrIso: string, newerYmOrIso: string): number {
  const y1 = Number(olderYmOrIso.slice(0, 4));
  const m1 = Number(olderYmOrIso.slice(5, 7));
  const y2 = Number(newerYmOrIso.slice(0, 4));
  const m2 = Number(newerYmOrIso.slice(5, 7));
  if (!y1 || !m1 || !y2 || !m2) return 0;
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1));
}

export function buildCapeAuditSummary(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  referenceDateIso = new Date().toISOString().slice(0, 10)
): CapeAuditSummary {
  const shillerCape = pointsMap.get("shiller:CAPE") ?? [];
  const shillerSp = pointsMap.get("shiller:SP_PRICE") ?? [];
  const dailySpx = pointsMap.get("yahoo:^GSPC") ?? [];
  const nowcastPts = pointsMap.get("derived:CAPE_NOWCAST") ?? [];

  const spByYm = new Map(shillerSp.map((p) => [p.observedAt.slice(0, 7), p.value]));
  const sortedCape = [...shillerCape].sort((a, b) => a.observedAt.localeCompare(b.observedAt));

  let officialCape: number | null = null;
  let officialMonth: string | null = null;
  let officialSpPrice: number | null = null;

  for (let i = sortedCape.length - 1; i >= 0; i -= 1) {
    const pt = sortedCape[i]!;
    const ym = pt.observedAt.slice(0, 7);
    const sp = spByYm.get(ym);
    if (sp && sp > 0) {
      officialCape = Math.round(pt.value * 100) / 100;
      officialMonth = ym;
      officialSpPrice = Math.round(sp * 100) / 100;
      break;
    }
  }

  const latestSpx = dailySpx.at(-1) ?? null;
  const storedNowcastCape = nowcastPts.at(-1)?.value ?? null;
  const handComputedNowcastCape =
    officialCape !== null && officialSpPrice !== null && latestSpx
      ? Math.round(officialCape * (latestSpx.value / officialSpPrice) * 100) / 100
      : null;

  const targetRefDate = latestSpx?.observedAt.slice(0, 10) ?? referenceDateIso;
  const ageMonths = officialMonth ? computeMonthsBetween(officialMonth, targetRefDate) : 99;

  const lag1Backtest = runCapeNowcastBacktest(shillerCape, shillerSp, 1);
  const lag3Backtest = runCapeNowcastBacktest(shillerCape, shillerSp, 3);
  const lag12Backtest = runCapeNowcastBacktest(shillerCape, shillerSp, 12);

  let status: "ok" | "warn" | "fail" = "ok";
  let statusReason = `Official Shiller CAPE (${officialMonth ?? "N/A"}) is current within ${ageMonths} month(s), and stored nowcast matches formula.`;

  if (officialCape === null || officialMonth === null || handComputedNowcastCape === null) {
    status = "fail";
    statusReason = "Shiller CAPE or S&P 500 baseline series is missing.";
  } else if (
    storedNowcastCape !== null &&
    Math.abs(storedNowcastCape - handComputedNowcastCape) > 0.25
  ) {
    status = "fail";
    statusReason = `Stored nowcast (${storedNowcastCape.toFixed(1)}×) diverges from formula (${handComputedNowcastCape.toFixed(1)}×). Re-sync derived series.`;
  } else if (ageMonths > 6) {
    status = "fail";
    statusReason = `Official Shiller baseline (${officialMonth}) is ${ageMonths} months old (>6m threshold), causing earnings-growth drift bias (historical 12m MAE ${lag12Backtest.maeX.toFixed(2)}×).`;
  } else if (ageMonths > 2) {
    status = "warn";
    statusReason = `Official Shiller baseline (${officialMonth}) is ${ageMonths} months behind latest close; minor earnings lag is possible.`;
  }

  return {
    officialCape,
    officialMonth,
    officialSpPrice,
    liveSpx: latestSpx ? Math.round(latestSpx.value * 100) / 100 : null,
    liveSpxDate: latestSpx?.observedAt.slice(0, 10) ?? null,
    storedNowcastCape:
      storedNowcastCape !== null ? Math.round(storedNowcastCape * 100) / 100 : null,
    handComputedNowcastCape,
    ageMonths,
    lag1Backtest,
    lag3Backtest,
    lag12Backtest,
    status,
    statusReason,
  };
}
