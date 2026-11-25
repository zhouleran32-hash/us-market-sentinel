import { DEFAULT_STRUCTURAL_SCENARIOS } from "@/config/scenarios";
import type { SeriesPointLite } from "@/lib/risk/core-model";
import type {
  CapeDecileReturnRow,
  FarFutureReport,
  RealYieldInflationCell,
  StructuralScenarioItem,
} from "@/lib/scenarios/types";
import {
  getLatestValue,
  getSortedSeries,
  getTrailingChange,
  quantileSorted,
  round1,
  round2,
} from "@/lib/scenarios/utils";

interface ShillerMonthlyPoint {
  ym: string;
  year: number;
  month: number;
  cape: number | null;
  realTrIndex: number;
  cpi: number | null;
  cpiYoyPct: number | null;
  nominalRatePct: number | null;
  realYieldPct: number | null;
}

function buildAlignedShillerMonthly(
  pointsMap: Map<string, SeriesPointLite[]>,
  asOfDate?: string
): { rows: ShillerMonthlyPoint[]; usedTotalReturn: boolean } {
  const trpPts = getSortedSeries(pointsMap, "shiller:TRP", asOfDate);
  const pricePts = getSortedSeries(pointsMap, "shiller:SP_PRICE", asOfDate);
  const capePts = getSortedSeries(pointsMap, "shiller:CAPE", asOfDate);
  const cpiPts = getSortedSeries(pointsMap, "shiller:CPI", asOfDate);
  const ratePts = getSortedSeries(pointsMap, "shiller:RATE", asOfDate);

  const byYm = new Map<
    string,
    { trp?: number; price?: number; cape?: number; cpi?: number; rate?: number }
  >();
  const touch = (ym: string) => {
    let entry = byYm.get(ym);
    if (!entry) {
      entry = {};
      byYm.set(ym, entry);
    }
    return entry;
  };

  for (const p of trpPts) touch(p.observedAt.slice(0, 7)).trp = p.value;
  for (const p of pricePts) touch(p.observedAt.slice(0, 7)).price = p.value;
  for (const p of capePts) touch(p.observedAt.slice(0, 7)).cape = p.value;
  for (const p of cpiPts) touch(p.observedAt.slice(0, 7)).cpi = p.value;
  for (const p of ratePts) touch(p.observedAt.slice(0, 7)).rate = p.value;

  const usedTotalReturn = trpPts.length >= 60;
  const sortedYms = [...byYm.keys()].sort();
  const rows: ShillerMonthlyPoint[] = [];

  for (const ym of sortedYms) {
    const entry = byYm.get(ym)!;
    const [yStr, mStr] = ym.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const realIndex =
      usedTotalReturn && entry.trp !== undefined
        ? entry.trp
        : entry.price !== undefined && entry.cpi !== undefined && entry.cpi > 0
          ? (entry.price / entry.cpi) * 100
          : null;

    if (realIndex === null || !Number.isFinite(realIndex) || realIndex <= 0) continue;

    rows.push({
      ym,
      year,
      month,
      cape: entry.cape ?? null,
      realTrIndex: realIndex,
      cpi: entry.cpi ?? null,
      cpiYoyPct: null,
      nominalRatePct: entry.rate ?? null,
      realYieldPct: null,
    });
  }

  // Compute trailing 12-month CPI YoY & historical ex-post / real yield proxy
  const cpiByYm = new Map<string, number>();
  for (const r of rows) {
    if (r.cpi !== null && r.cpi > 0) cpiByYm.set(r.ym, r.cpi);
  }
  for (const r of rows) {
    if (r.cpi !== null && r.cpi > 0) {
      const prevYm = `${r.year - 1}-${String(r.month).padStart(2, "0")}`;
      const prevCpi = cpiByYm.get(prevYm);
      if (prevCpi && prevCpi > 0) {
        r.cpiYoyPct = round2(((r.cpi - prevCpi) / prevCpi) * 100);
      }
    }
    if (r.nominalRatePct !== null && r.cpiYoyPct !== null) {
      r.realYieldPct = round2(r.nominalRatePct - r.cpiYoyPct);
    }
  }

  return { rows, usedTotalReturn };
}

function forwardAnnualizedRealReturnPct(
  rows: ShillerMonthlyPoint[],
  ymIndex: Map<string, number>,
  rowIdx: number,
  years: number
): number | null {
  const start = rows[rowIdx];
  if (!start || start.realTrIndex <= 0) return null;
  const targetYm = `${start.year + years}-${String(start.month).padStart(2, "0")}`;
  const fwdIdx = ymIndex.get(targetYm);
  if (fwdIdx === undefined) return null;
  const end = rows[fwdIdx];
  if (!end || end.realTrIndex <= 0) return null;
  const cagr = (Math.pow(end.realTrIndex / start.realTrIndex, 1 / years) - 1) * 100;
  return Number.isFinite(cagr) ? round2(cagr) : null;
}

function summarizeDistribution(values: number[]): {
  count: number;
  median: number | null;
  p10: number | null;
  p90: number | null;
  pctNegative: number | null;
} {
  if (values.length === 0) {
    return { count: 0, median: null, p10: null, p90: null, pctNegative: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const neg = sorted.filter((v) => v < 0).length;
  return {
    count: sorted.length,
    median: quantileSorted(sorted, 0.5),
    p10: quantileSorted(sorted, 0.1),
    p90: quantileSorted(sorted, 0.9),
    pctNegative: round1((neg / sorted.length) * 100),
  };
}

function classifyRealYieldBucket(ry: number): string {
  if (ry < 1.0) return "Low (<1%)";
  if (ry <= 2.5) return "Moderate (1%–2.5%)";
  return "High (>2.5%)";
}

function classifyInflationBucket(inf: number): string {
  if (inf < 2.0) return "Low (<2%)";
  if (inf <= 4.0) return "Moderate (2%–4%)";
  return "High (>4%)";
}

export function buildFarFutureScenarios(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  asOfDate?: string;
  structuralDescriptionOverrides?: Record<string, string>;
}): FarFutureReport {
  const { pointsMap, asOfDate, structuralDescriptionOverrides } = params;
  const { rows, usedTotalReturn } = buildAlignedShillerMonthly(pointsMap, asOfDate);

  const evalDate = asOfDate ?? rows.at(-1)?.ym.concat("-01") ?? "2026-11-25";
  const ymIndex = new Map<string, number>();
  rows.forEach((r, idx) => ymIndex.set(r.ym, idx));

  const currentCape =
    getLatestValue(pointsMap, "derived:CAPE_NOWCAST", asOfDate) ??
    getLatestValue(pointsMap, "shiller:CAPE", asOfDate) ??
    rows.at(-1)?.cape ??
    null;

  // Build empirical CAPE deciles across all historical months with CAPE + >=5Y forward data
  const decileRecords: Array<{
    cape: number;
    fwd5y: number | null;
    fwd10y: number | null;
  }> = [];

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]!;
    if (r.cape === null || r.cape <= 0) continue;
    const fwd5y = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 5);
    const fwd10y = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 10);
    if (fwd5y === null && fwd10y === null) continue;
    decileRecords.push({ cape: r.cape, fwd5y, fwd10y });
  }

  decileRecords.sort((a, b) => a.cape - b.cape);

  const capeDeciles: CapeDecileReturnRow[] = [];
  let currentCapeDecile: number | null = null;

  if (decileRecords.length >= 20) {
    for (let d = 0; d < 10; d += 1) {
      const startIdx = Math.floor((d * decileRecords.length) / 10);
      const endIdx =
        d === 9 ? decileRecords.length : Math.floor(((d + 1) * decileRecords.length) / 10);
      const slice = decileRecords.slice(startIdx, endIdx);
      const minC = round1(slice[0]!.cape);
      const maxC = round1(slice[slice.length - 1]!.cape);

      const ret5 = slice.map((x) => x.fwd5y).filter((v): v is number => v !== null);
      const ret10 = slice.map((x) => x.fwd10y).filter((v): v is number => v !== null);
      const s5 = summarizeDistribution(ret5);
      const s10 = summarizeDistribution(ret10);

      const matchesCurrent =
        currentCape !== null &&
        ((d === 0 && currentCape <= maxC) ||
          (d === 9 && currentCape >= minC) ||
          (currentCape >= minC && currentCape <= maxC));

      if (matchesCurrent && currentCapeDecile === null) {
        currentCapeDecile = d + 1;
      }

      capeDeciles.push({
        decile: d + 1,
        label: `D${d + 1} (${minC.toFixed(1)}–${maxC.toFixed(1)}x)`,
        capeMin: minC,
        capeMax: maxC,
        sampleMonths5y: s5.count,
        sampleMonths10y: s10.count,
        real5yMedianPct: s5.median,
        real5yP10Pct: s5.p10,
        real5yP90Pct: s5.p90,
        real5yPctNegative: s5.pctNegative,
        real10yMedianPct: s10.median,
        real10yP10Pct: s10.p10,
        real10yP90Pct: s10.p90,
        real10yPctNegative: s10.pctNegative,
        isCurrentDecile: false,
      });
    }

    if (currentCapeDecile !== null) {
      const idx = currentCapeDecile - 1;
      if (capeDeciles[idx]) capeDeciles[idx]!.isCurrentDecile = true;
    }
  }

  // Real Yield x Inflation Matrix
  const currentRealYield =
    getLatestValue(pointsMap, "fred:DFII10", asOfDate) ??
    (() => {
      const nom = getLatestValue(pointsMap, "fred:DGS10", asOfDate);
      const inf = getTrailingChange(pointsMap, "fred:CPIAUCSL", 365, "yoy", asOfDate);
      return nom !== null && inf !== null ? round2(nom - inf) : (rows.at(-1)?.realYieldPct ?? null);
    })();
  const currentInflation =
    getTrailingChange(pointsMap, "fred:CPIAUCSL", 365, "yoy", asOfDate) ??
    rows.at(-1)?.cpiYoyPct ??
    null;

  const curRyBucket =
    currentRealYield !== null ? classifyRealYieldBucket(currentRealYield) : "Moderate (1%–2.5%)";
  const curInfBucket =
    currentInflation !== null ? classifyInflationBucket(currentInflation) : "Moderate (2%–4%)";

  const ryBuckets = ["Low (<1%)", "Moderate (1%–2.5%)", "High (>2.5%)"] as const;
  const infBuckets = ["Low (<2%)", "Moderate (2%–4%)", "High (>4%)"] as const;

  const regimeMap = new Map<string, { r5: number[]; r10: number[] }>();
  for (const ry of ryBuckets) {
    for (const inf of infBuckets) {
      regimeMap.set(`${ry}|${inf}`, { r5: [], r10: [] });
    }
  }

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]!;
    if (r.realYieldPct === null || r.cpiYoyPct === null) continue;
    const fwd5 = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 5);
    const fwd10 = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 10);
    if (fwd5 === null && fwd10 === null) continue;
    const key = `${classifyRealYieldBucket(r.realYieldPct)}|${classifyInflationBucket(r.cpiYoyPct)}`;
    const cell = regimeMap.get(key);
    if (cell) {
      if (fwd5 !== null) cell.r5.push(fwd5);
      if (fwd10 !== null) cell.r10.push(fwd10);
    }
  }

  const regimeMatrix: RealYieldInflationCell[] = [];
  for (const ry of ryBuckets) {
    for (const inf of infBuckets) {
      const cell = regimeMap.get(`${ry}|${inf}`)!;
      const s5 = summarizeDistribution(cell.r5);
      const s10 = summarizeDistribution(cell.r10);
      regimeMatrix.push({
        realYieldBucket: ry,
        inflationBucket: inf,
        sampleMonths: Math.max(s5.count, s10.count),
        real5yMedianPct: s5.median,
        real10yMedianPct: s10.median,
        real10yP10Pct: s10.p10,
        real10yP90Pct: s10.p90,
        isCurrentRegime: ry === curRyBucket && inf === curInfBucket,
      });
    }
  }

  // Structural Scenarios computed purely from historical real return spans
  const structuralScenarios: StructuralScenarioItem[] = DEFAULT_STRUCTURAL_SCENARIOS.map((def) => {
    const spanRows = rows.filter((r) => r.year >= def.startYear && r.year <= def.endYear);
    const ret5s: number[] = [];
    const ret10s: number[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i]!;
      if (r.year < def.startYear || r.year > def.endYear) continue;
      const r5 = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 5);
      const r10 = forwardAnnualizedRealReturnPct(rows, ymIndex, i, 10);
      if (r5 !== null) ret5s.push(r5);
      if (r10 !== null) ret10s.push(r10);
    }

    const s5 = summarizeDistribution(ret5s);
    const s10 = summarizeDistribution(ret10s);

    let spanCagr: number | null = null;
    let spanMaxDd: number | null = null;
    if (spanRows.length >= 24) {
      const first = spanRows[0]!;
      const last = spanRows[spanRows.length - 1]!;
      const yrs = Math.max(1, last.year - first.year + (last.month - first.month) / 12);
      if (first.realTrIndex > 0 && last.realTrIndex > 0) {
        spanCagr = round2((Math.pow(last.realTrIndex / first.realTrIndex, 1 / yrs) - 1) * 100);
      }
      let peak = spanRows[0]!.realTrIndex;
      let worst = 0;
      for (const r of spanRows) {
        if (r.realTrIndex > peak) peak = r.realTrIndex;
        const dd = (1 - r.realTrIndex / peak) * 100;
        if (dd > worst) worst = dd;
      }
      spanMaxDd = round1(worst);
    }

    const editedText = structuralDescriptionOverrides?.[def.id];
    const hasOverride = typeof editedText === "string" && editedText.trim().length > 0;

    return {
      id: def.id,
      title: def.defaultTitle,
      historicalSpanLabel: def.historicalSpanLabel,
      startYear: def.startYear,
      endYear: def.endYear,
      description: hasOverride ? editedText.trim() : def.defaultDescription,
      isDescriptionEdited: hasOverride,
      sampleWindows5y: s5.count,
      sampleWindows10y: s10.count,
      real5yMedianPct: s5.median,
      real5yP10Pct: s5.p10,
      real5yP90Pct: s5.p90,
      real10yMedianPct: s10.median,
      real10yP10Pct: s10.p10,
      real10yP90Pct: s10.p90,
      spanTotalRealCagrPct: spanCagr,
      spanWorstRealDrawdownPct: spanMaxDd,
    };
  });

  const firstYear = rows[0]?.year ?? 1871;
  const lastYm = rows.at(-1)?.ym ?? evalDate.slice(0, 7);

  return {
    asOfDate: evalDate,
    dataBasisLabel: usedTotalReturn
      ? `Shiller Real Total Return (${firstYear}–${lastYm}, dividends reinvested)`
      : `Shiller Real Price Return (${firstYear}–${lastYm}, CPI-adjusted)`,
    disclosure:
      "Historical base rates across 1871+ valuation & rate regimes — not a timing forecast. Starting CAPE strongly shapes 10-year expected real returns, while individual paths still vary widely around the median.",
    currentCape: currentCape !== null ? round1(currentCape) : null,
    currentCapeDecile,
    currentRealYieldPct: currentRealYield !== null ? round2(currentRealYield) : null,
    currentInflationYoyPct: currentInflation !== null ? round2(currentInflation) : null,
    currentRegimeLabel: `${curRyBucket} real yield × ${curInfBucket} CPI`,
    capeDeciles,
    regimeMatrix,
    structuralScenarios,
  };
}
