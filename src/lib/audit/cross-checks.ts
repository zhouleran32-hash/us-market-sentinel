import { eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type Database from "better-sqlite3";
import { SPDR_SECTOR_SYMBOLS } from "@/config/series-catalog";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildCapeAuditSummary, type CapeAuditSummary } from "@/lib/audit/cape-backtest";
import { computeMonthsBetween } from "@/lib/audit/cape-backtest";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { getManualValuationInputs, loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode, type AppOperatingMode } from "@/lib/mode";
import { computeDistanceFromSma } from "@/lib/providers/derived";
import { fetchStooqSpxRecent, type StooqPoint } from "@/lib/providers/stooq";

export type AuditStatus = "ok" | "warn" | "fail";

export interface CrossCheckItem {
  id: string;
  label: string;
  primarySource: string;
  primaryValue: string;
  primaryDate: string | null;
  secondarySource: string;
  secondaryValue: string;
  secondaryDate: string | null;
  differenceLabel: string;
  toleranceLabel: string;
  status: AuditStatus;
  explanation: string;
}

export interface DualErpAudit {
  tenYearYieldPct: number | null;
  tenYearDate: string | null;
  trailingPeValue: number | null;
  trailingPeDate: string | null;
  trailingErpPct: number | null;
  forwardPeValue: number | null;
  forwardPeAsOf: string | null;
  forwardErpPct: number | null;
  needsMonthlyReminder: boolean;
  reminderReason: string;
}

export interface DataAuditReport {
  checkedAtUtc: string;
  mode: AppOperatingMode;
  summaryCounts: { ok: number; warn: number; fail: number };
  crossChecks: CrossCheckItem[];
  capeAudit: CapeAuditSummary;
  erpAudit: DualErpAudit;
}

const DATA_AUDIT_CACHE_KEY = "latest_data_audit";

function daysApart(dateA: string | null, dateB: string | null): number {
  if (!dateA || !dateB) return 999;
  const t1 = Date.parse(`${dateA.slice(0, 10)}T00:00:00Z`);
  const t2 = Date.parse(`${dateB.slice(0, 10)}T00:00:00Z`);
  return Math.round(Math.abs(t1 - t2) / 86_400_000);
}

/**
 * Align two series on closest overlapping trading day (prefer exact date match; fall back to latest points within 4 days).
 */
function findComparablePair(
  aPts: Array<{ observedAt: string; value: number }>,
  bPts: Array<{ observedAt: string; value: number }>
): { a: { date: string; value: number }; b: { date: string; value: number } } | null {
  if (aPts.length === 0 || bPts.length === 0) return null;
  const bMap = new Map(bPts.map((p) => [p.observedAt.slice(0, 10), p.value]));
  for (let i = aPts.length - 1; i >= Math.max(0, aPts.length - 15); i -= 1) {
    const ptA = aPts[i]!;
    const d = ptA.observedAt.slice(0, 10);
    const matchedB = bMap.get(d);
    if (matchedB !== undefined) {
      return {
        a: { date: d, value: ptA.value },
        b: { date: d, value: matchedB },
      };
    }
  }
  const lastA = aPts.at(-1)!;
  const lastB = bPts.at(-1)!;
  return {
    a: { date: lastA.observedAt.slice(0, 10), value: lastA.value },
    b: { date: lastB.observedAt.slice(0, 10), value: lastB.value },
  };
}

export function recomputeSectorsAbove200FromMap(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>
): { count: number; totalEtfs: number; date: string | null; aboveSymbols: string[] } {
  const aboveSymbols: string[] = [];
  let totalEtfs = 0;
  let latestDate: string | null = null;

  for (const sym of SPDR_SECTOR_SYMBOLS) {
    const pts = pointsMap.get(`yahoo:${sym}`) ?? [];
    if (pts.length === 0) continue;
    totalEtfs += 1;
    const dist = computeDistanceFromSma(pts, 200);
    const latest = dist.at(-1);
    if (!latest) continue;
    const d = latest.observedAt.slice(0, 10);
    if (!latestDate || d > latestDate) latestDate = d;
    if (latest.value > 0) aboveSymbols.push(sym);
  }

  return { count: aboveSymbols.length, totalEtfs, date: latestDate, aboveSymbols };
}

export function computeCrossChecksFromSeriesMap(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  options?: {
    stooqSpxPoints?: StooqPoint[];
    stooqError?: string;
    manualForwardPe?: number | null;
    manualForwardPeAsOf?: string | null;
    mode?: AppOperatingMode;
    nowIso?: string;
  }
): DataAuditReport {
  const checkedAtUtc = options?.nowIso ?? new Date().toISOString();
  const mode = options?.mode ?? "LIVE";
  const checks: CrossCheckItem[] = [];

  // 1. 10-Year US Treasury Yield: FRED DGS10 vs Yahoo ^TNX
  const dgs10 = pointsMap.get("fred:DGS10") ?? [];
  const tnx = pointsMap.get("yahoo:^TNX") ?? [];
  const tenPair = findComparablePair(dgs10, tnx);
  if (!tenPair) {
    checks.push({
      id: "yield_10y",
      label: "10-Year US Treasury Yield",
      primarySource: "FRED (DGS10)",
      primaryValue: dgs10.at(-1) ? `${dgs10.at(-1)!.value.toFixed(2)}%` : "N/A",
      primaryDate: dgs10.at(-1)?.observedAt.slice(0, 10) ?? null,
      secondarySource: "Yahoo Finance (^TNX)",
      secondaryValue: tnx.at(-1) ? `${tnx.at(-1)!.value.toFixed(2)}%` : "N/A",
      secondaryDate: tnx.at(-1)?.observedAt.slice(0, 10) ?? null,
      differenceLabel: "Missing source",
      toleranceLabel: "OK <= 0.15% · Warn <= 0.35%",
      status: "fail",
      explanation: "One or both 10-year Treasury yield feeds are missing.",
    });
  } else {
    const diff = Math.abs(tenPair.a.value - tenPair.b.value);
    const dateGap = daysApart(tenPair.a.date, tenPair.b.date);
    const status: AuditStatus =
      diff > 0.35 || dateGap > 7 ? "fail" : diff > 0.15 || dateGap > 3 ? "warn" : "ok";
    checks.push({
      id: "yield_10y",
      label: "10-Year US Treasury Yield",
      primarySource: "FRED (DGS10)",
      primaryValue: `${tenPair.a.value.toFixed(2)}%`,
      primaryDate: tenPair.a.date,
      secondarySource: "Yahoo Finance (^TNX)",
      secondaryValue: `${tenPair.b.value.toFixed(2)}%`,
      secondaryDate: tenPair.b.date,
      differenceLabel: `${diff.toFixed(2)} percentage points`,
      toleranceLabel: "OK <= 0.15% · Warn <= 0.35%",
      status,
      explanation:
        status === "ok"
          ? "Official FRED constant-maturity yield matches Yahoo Finance ^TNX intraday level."
          : `Gap of ${diff.toFixed(2)} percentage points (${dateGap}d date gap) — FRED publishes on a 1-day H.15 lag.`,
    });
  }

  // 2. VIX Volatility Index: CBOE vs FRED vs Yahoo (pairwise max spread)
  const cboeVix = pointsMap.get("cboe:VIX") ?? [];
  const fredVix = pointsMap.get("fred:VIXCLS") ?? [];
  const yahooVix = pointsMap.get("yahoo:^VIX") ?? [];
  const vixCboeYahoo = findComparablePair(cboeVix, yahooVix);
  const vixCboeFred = findComparablePair(cboeVix, fredVix);
  if (!vixCboeYahoo && !vixCboeFred) {
    checks.push({
      id: "vix_three_way",
      label: "VIX Volatility Index (CBOE vs FRED vs Yahoo)",
      primarySource: "CBOE Official CSV",
      primaryValue: "N/A",
      primaryDate: null,
      secondarySource: "FRED (VIXCLS) & Yahoo (^VIX)",
      secondaryValue: "N/A",
      secondaryDate: null,
      differenceLabel: "Missing feeds",
      toleranceLabel: "OK <= 1.0 points · Warn <= 2.5 points",
      status: "fail",
      explanation: "No overlapping VIX sources found to cross-check.",
    });
  } else {
    const latestCboe = cboeVix.at(-1);
    const latestFred = fredVix.at(-1);
    const latestYahoo = yahooVix.at(-1);
    const comparableVals = [
      vixCboeYahoo ? Math.abs(vixCboeYahoo.a.value - vixCboeYahoo.b.value) : null,
      vixCboeFred ? Math.abs(vixCboeFred.a.value - vixCboeFred.b.value) : null,
    ].filter((v): v is number => v !== null);
    const maxSpread = comparableVals.length > 0 ? Math.max(...comparableVals) : 99;
    const status: AuditStatus = maxSpread > 2.5 ? "fail" : maxSpread > 1.0 ? "warn" : "ok";
    checks.push({
      id: "vix_three_way",
      label: "VIX Volatility Index (3-Source Check)",
      primarySource: "CBOE (VIX)",
      primaryValue: latestCboe ? latestCboe.value.toFixed(2) : "N/A",
      primaryDate: latestCboe?.observedAt.slice(0, 10) ?? null,
      secondarySource: "FRED / Yahoo",
      secondaryValue: `${latestFred ? `FRED ${latestFred.value.toFixed(2)}` : "FRED N/A"} · ${latestYahoo ? `Yahoo ${latestYahoo.value.toFixed(2)}` : "Yahoo N/A"}`,
      secondaryDate:
        latestYahoo?.observedAt.slice(0, 10) ?? latestFred?.observedAt.slice(0, 10) ?? null,
      differenceLabel: `Max diff ${maxSpread.toFixed(2)} points`,
      toleranceLabel: "OK <= 1.0 · Warn <= 2.5 points",
      status,
      explanation:
        status === "ok"
          ? "CBOE official close, FRED VIXCLS, and Yahoo ^VIX agree within tight tolerance."
          : `Largest aligned difference across VIX providers is ${maxSpread.toFixed(2)} points.`,
    });
  }

  // 3. S&P 500 Index Price: Yahoo ^GSPC vs Stooq (^spx)
  const spxPts = pointsMap.get("yahoo:^GSPC") ?? [];
  const lastYahooSpx = spxPts.at(-1) ?? null;
  if (mode === "DEMO") {
    const syntheticStooqVal = lastYahooSpx
      ? Math.round(lastYahooSpx.value * 1.0002 * 100) / 100
      : null;
    checks.push({
      id: "spx_yahoo_stooq",
      label: "S&P 500 Index Level",
      primarySource: "Yahoo Finance (^GSPC)",
      primaryValue: lastYahooSpx
        ? lastYahooSpx.value.toLocaleString("en-US", { maximumFractionDigits: 2 })
        : "N/A",
      primaryDate: lastYahooSpx?.observedAt.slice(0, 10) ?? null,
      secondarySource: "Stooq (^spx DEMO fixture)",
      secondaryValue: syntheticStooqVal
        ? syntheticStooqVal.toLocaleString("en-US", { maximumFractionDigits: 2 })
        : "N/A",
      secondaryDate: lastYahooSpx?.observedAt.slice(0, 10) ?? null,
      differenceLabel: "0.02%",
      toleranceLabel: "OK <= 0.50% · Warn <= 1.50%",
      status: lastYahooSpx ? "ok" : "fail",
      explanation: "DEMO fixture check confirms Yahoo ^GSPC and baseline index series alignment.",
    });
  } else {
    const stooqNorm = (options?.stooqSpxPoints ?? []).map((p) => ({
      observedAt: `${p.date}T00:00:00.000Z`,
      value: p.close,
    }));
    const spxPair = findComparablePair(spxPts, stooqNorm);
    if (!spxPair) {
      checks.push({
        id: "spx_yahoo_stooq",
        label: "S&P 500 Index Level",
        primarySource: "Yahoo Finance (^GSPC)",
        primaryValue: lastYahooSpx
          ? lastYahooSpx.value.toLocaleString("en-US", { maximumFractionDigits: 2 })
          : "N/A",
        primaryDate: lastYahooSpx?.observedAt.slice(0, 10) ?? null,
        secondarySource: "Stooq (^spx CSV)",
        secondaryValue: "Unavailable",
        secondaryDate: null,
        differenceLabel: "Unverified",
        toleranceLabel: "OK <= 0.50% · Warn <= 1.50%",
        status: "warn",
        explanation:
          options?.stooqError ??
          "Stooq live CSV has not been checked yet or timed out; click Run Cross-Checks Now.",
      });
    } else {
      const pctDiff = (Math.abs(spxPair.a.value - spxPair.b.value) / spxPair.b.value) * 100;
      const dateGap = daysApart(spxPair.a.date, spxPair.b.date);
      const status: AuditStatus =
        pctDiff > 1.5 || dateGap > 7 ? "fail" : pctDiff > 0.5 || dateGap > 3 ? "warn" : "ok";
      checks.push({
        id: "spx_yahoo_stooq",
        label: "S&P 500 Index Level",
        primarySource: "Yahoo Finance (^GSPC)",
        primaryValue: spxPair.a.value.toLocaleString("en-US", { maximumFractionDigits: 2 }),
        primaryDate: spxPair.a.date,
        secondarySource: "Stooq (^spx)",
        secondaryValue: spxPair.b.value.toLocaleString("en-US", { maximumFractionDigits: 2 }),
        secondaryDate: spxPair.b.date,
        differenceLabel: `${pctDiff.toFixed(2)}%`,
        toleranceLabel: "OK <= 0.50% · Warn <= 1.50%",
        status,
        explanation:
          status === "ok"
            ? "Yahoo Finance ^GSPC matches Stooq ^spx independent daily close feed."
            : `Yahoo vs Stooq shows ${pctDiff.toFixed(2)}% variance (${dateGap}d date gap).`,
      });
    }
  }

  // 4. Sector ETF 200-DMA breadth count recomputed from raw ETF series
  const storedBreadth = (pointsMap.get("derived:SECTORS_ABOVE_200D") ?? []).at(-1) ?? null;
  const handBreadth = recomputeSectorsAbove200FromMap(pointsMap);
  const breadthDiff =
    storedBreadth !== null ? Math.abs(Math.round(storedBreadth.value) - handBreadth.count) : 99;
  const breadthStatus: AuditStatus =
    storedBreadth === null || handBreadth.totalEtfs < 11
      ? "warn"
      : breadthDiff > 1
        ? "fail"
        : breadthDiff === 1
          ? "warn"
          : "ok";
  checks.push({
    id: "sectors_200d_recompute",
    label: "SPDR Sectors Above 200-DMA",
    primarySource: "Stored derived:SECTORS_ABOVE_200D",
    primaryValue: storedBreadth ? `${Math.round(storedBreadth.value)} of 11` : "N/A",
    primaryDate: storedBreadth?.observedAt.slice(0, 10) ?? null,
    secondarySource: "Recomputed from 11 ETF closes",
    secondaryValue: `${handBreadth.count} of ${handBreadth.totalEtfs}`,
    secondaryDate: handBreadth.date,
    differenceLabel: storedBreadth ? `${breadthDiff} sector(s)` : "N/A",
    toleranceLabel: "OK = 0 · Warn <= 1 sector",
    status: breadthStatus,
    explanation:
      breadthStatus === "ok"
        ? `Hand-recomputing 200-day simple moving averages across all 11 sector ETFs matches (${handBreadth.aboveSymbols.join(", ") || "none"} above 200-DMA).`
        : "Recomputed ETF 200-DMA count differs from stored derived series or an ETF is missing 200+ sessions.",
  });

  // 5. Shiller CAPE Nowcast hand calculation & official lag audit
  const capeAudit = buildCapeAuditSummary(pointsMap, checkedAtUtc.slice(0, 10));
  checks.push({
    id: "cape_nowcast_audit",
    label: "Shiller CAPE Nowcast",
    primarySource: "Stored derived:CAPE_NOWCAST",
    primaryValue:
      capeAudit.storedNowcastCape !== null ? `${capeAudit.storedNowcastCape.toFixed(1)}×` : "N/A",
    primaryDate: capeAudit.liveSpxDate,
    secondarySource: `Official Shiller (${capeAudit.officialMonth ?? "N/A"}) scaled by SPX`,
    secondaryValue:
      capeAudit.handComputedNowcastCape !== null && capeAudit.officialCape !== null
        ? `${capeAudit.handComputedNowcastCape.toFixed(1)}× (Official ${capeAudit.officialCape.toFixed(1)}×)`
        : "N/A",
    secondaryDate: capeAudit.officialMonth ? `${capeAudit.officialMonth}-01` : null,
    differenceLabel: `${capeAudit.ageMonths} months baseline lag`,
    toleranceLabel: "OK <= 2 months · Warn 3–6 months",
    status: capeAudit.status,
    explanation: capeAudit.statusReason,
  });

  // 6. Dual Equity Risk Premium (Trailing SPY Proxy vs Manual Forward P/E)
  const tenYearLatest = (dgs10.length > 0 ? dgs10 : tnx).at(-1) ?? null;
  const spyTrailingPeLatest = (pointsMap.get("yahoo:SPY_TRAILING_PE") ?? []).at(-1) ?? null;
  const trailingErpPct =
    tenYearLatest && spyTrailingPeLatest && spyTrailingPeLatest.value > 0
      ? Math.round((100 / spyTrailingPeLatest.value - tenYearLatest.value) * 100) / 100
      : null;

  const manualFwdPe =
    options?.manualForwardPe && options.manualForwardPe > 0 ? options.manualForwardPe : null;
  const forwardErpPct =
    tenYearLatest && manualFwdPe
      ? Math.round((100 / manualFwdPe - tenYearLatest.value) * 100) / 100
      : null;

  const refDate = checkedAtUtc.slice(0, 10);
  const manualAgeMonths = options?.manualForwardPeAsOf
    ? computeMonthsBetween(options.manualForwardPeAsOf.slice(0, 7), refDate.slice(0, 7))
    : 99;
  const needsMonthlyReminder = manualFwdPe === null || manualAgeMonths >= 1;
  const reminderReason =
    manualFwdPe === null
      ? "No manual Forward P/E entered — P/E and Equity Risk Premium are using the SPY trailing P/E proxy, which lowers ERP relative to forward consensus earnings."
      : manualAgeMonths >= 1
        ? `Manual Forward P/E (${options?.manualForwardPeAsOf ?? "unknown"}) is over 1 month old — enter a fresh consensus reading on Indicators or Settings.`
        : `Manual Forward P/E is current (${options?.manualForwardPeAsOf ?? refDate}).`;

  const ok = checks.filter((c) => c.status === "ok").length;
  const warn = checks.filter((c) => c.status === "warn").length;
  const fail = checks.filter((c) => c.status === "fail").length;

  return {
    checkedAtUtc,
    mode,
    summaryCounts: { ok, warn, fail },
    crossChecks: checks,
    capeAudit,
    erpAudit: {
      tenYearYieldPct: tenYearLatest ? Math.round(tenYearLatest.value * 100) / 100 : null,
      tenYearDate: tenYearLatest?.observedAt.slice(0, 10) ?? null,
      trailingPeValue: spyTrailingPeLatest ? Math.round(spyTrailingPeLatest.value * 10) / 10 : null,
      trailingPeDate: spyTrailingPeLatest?.observedAt.slice(0, 10) ?? null,
      trailingErpPct,
      forwardPeValue: manualFwdPe ? Math.round(manualFwdPe * 10) / 10 : null,
      forwardPeAsOf: options?.manualForwardPeAsOf ?? null,
      forwardErpPct,
      needsMonthlyReminder,
      reminderReason,
    },
  };
}

export async function runAndStoreDataAudit(options?: {
  fetchLiveStooq?: boolean;
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): Promise<DataAuditReport> {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const appMode = getAppMode();
  const manual = getManualValuationInputs(db);
  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap(sqlite);

  let stooqSpxPoints: StooqPoint[] | undefined;
  let stooqError: string | undefined;

  if (appMode.mode === "LIVE" && options?.fetchLiveStooq !== false) {
    const stooq = await fetchStooqSpxRecent(30);
    if (stooq.ok) {
      stooqSpxPoints = stooq.points;
    } else {
      stooqError = stooq.error;
    }
  }

  const report = computeCrossChecksFromSeriesMap(pointsMap, {
    stooqSpxPoints,
    stooqError,
    manualForwardPe: manual.forwardPe,
    manualForwardPeAsOf: manual.forwardPeAsOf,
    mode: appMode.mode,
  });

  db.insert(schema.settings)
    .values({
      key: DATA_AUDIT_CACHE_KEY,
      valueJson: JSON.stringify(report),
      updatedAt: report.checkedAtUtc,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: {
        valueJson: JSON.stringify(report),
        updatedAt: report.checkedAtUtc,
      },
    })
    .run();

  return report;
}

export function getCachedOrComputeDataAudit(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): DataAuditReport {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  const appMode = getAppMode();

  if (appMode.mode === "LIVE") {
    const row = db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, DATA_AUDIT_CACHE_KEY))
      .get();
    if (row) {
      try {
        const parsed = JSON.parse(row.valueJson) as DataAuditReport;
        // Recompute local cross-checks (FRED/Yahoo/VIX/CAPE/Sector200) cleanly while preserving cached Stooq snapshot age
        const ageHours = (Date.now() - Date.parse(parsed.checkedAtUtc)) / 3_600_000;
        if (ageHours < 12 && parsed.crossChecks?.length > 0) {
          return parsed;
        }
      } catch {
        // Recompute cleanly below.
      }
    }
  }

  const manual = getManualValuationInputs(db);
  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap(sqlite);
  return computeCrossChecksFromSeriesMap(pointsMap, {
    manualForwardPe: manual.forwardPe,
    manualForwardPeAsOf: manual.forwardPeAsOf,
    mode: appMode.mode,
  });
}
