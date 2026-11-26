import { describe, expect, it } from "vitest";
import { buildCapeAuditSummary, runCapeNowcastBacktest } from "@/lib/audit/cape-backtest";
import { computeCrossChecksFromSeriesMap } from "@/lib/audit/cross-checks";
import { SPDR_SECTOR_SYMBOLS } from "@/config/series-catalog";
import { computeCapeNowcast } from "@/lib/providers/derived";
import { extractShillerUrlsFromHtml } from "@/lib/providers/shiller";
import { parseStooqDailyCsv } from "@/lib/providers/stooq";
import { computeAnalogReport } from "@/lib/risk/analogs";
import { buildCalibrationReport } from "@/lib/risk/calibration";
import { evaluateModelSanityRules } from "@/lib/risk/sanity";
import { computeDataSnapshotHash } from "@/lib/risk/snapshots";
import { BALANCED_WEIGHTS } from "@/config/risk-weights";
import { buildDemoHistorySeriesMap, buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { buildNearTermScenarios } from "@/lib/scenarios/near-term";

describe("Data Audit & Trust (SPEC.md 2.17)", () => {
  it("extracts protocol-relative // Shiller workbook links cleanly", () => {
    const html = `
      <a href="//img1.wsimg.com/blobby/go/e5e77e0b-59d1-44d9-ab25-4763ac982e53/downloads/249997aa-1eef-4237-93ec-2d319f7881ab/ie_data.xls?ver=1794837439406">
        Download IE Data
      </a>
    `;
    const urls = extractShillerUrlsFromHtml(html);
    expect(urls[0]).toBe(
      "https://img1.wsimg.com/blobby/go/e5e77e0b-59d1-44d9-ab25-4763ac982e53/downloads/249997aa-1eef-4237-93ec-2d319f7881ab/ie_data.xls?ver=1794837439406"
    );
  });

  it("aligns CAPE nowcast on the exact latest official CAPE month and backtests accurately", () => {
    const shillerCape = [
      { observedAt: "2026-08-01T00:00:00.000Z", value: 38.0 },
      { observedAt: "2026-09-01T00:00:00.000Z", value: 39.0 },
      { observedAt: "2026-10-01T00:00:00.000Z", value: 40.0 },
    ];
    // Suppose Shiller has an extra 2026-11 row for S&P price before CAPE is finalized:
    const shillerSp = [
      { observedAt: "2026-08-01T00:00:00.000Z", value: 7000 },
      { observedAt: "2026-09-01T00:00:00.000Z", value: 7200 },
      { observedAt: "2026-10-01T00:00:00.000Z", value: 7500 },
      { observedAt: "2026-11-01T00:00:00.000Z", value: 7600 },
    ];
    const dailySpx = [{ observedAt: "2026-11-25T00:00:00.000Z", value: 7500 }];

    const nowcast = computeCapeNowcast(shillerCape, shillerSp, dailySpx);
    // Must use 2026-10 CAPE=40.0 and 2026-10 SP=7500 (not mismatched 2026-11 SP=7600!)
    expect(nowcast[0]?.value).toBe(40);

    const bt = runCapeNowcastBacktest(shillerCape, shillerSp, 1);
    expect(bt.sampleCount).toBe(2);
    expect(bt.maeX).toBeGreaterThanOrEqual(0);
  });

  it("flags overly stale official Shiller baseline cleanly in CAPE audit", () => {
    const map = buildDemoSeriesMap();
    map.set("shiller:CAPE", [{ observedAt: "2024-09-01T00:00:00.000Z", value: 35.23 }]);
    map.set("shiller:SP_PRICE", [{ observedAt: "2024-09-01T00:00:00.000Z", value: 5520.07 }]);
    const audit = buildCapeAuditSummary(map, "2026-11-25");
    expect(audit.ageMonths).toBeGreaterThanOrEqual(24);
    expect(audit.status).toBe("fail");
  });

  it("parses Stooq daily S&P 500 CSV and runs source cross-checks + sector ETF recomputation", () => {
    const csv = `Date,Open,High,Low,Close,Volume\n2026-11-24,7190,7220,7170,7201.09,100\n2026-11-25,7200,7210,7150,7182.78,100`;
    const parsed = parseStooqDailyCsv(csv);
    expect(parsed).toHaveLength(2);
    expect(parsed.at(-1)?.close).toBe(7182.78);

    const map = buildDemoSeriesMap();
    expect(SPDR_SECTOR_SYMBOLS).toHaveLength(11);
    const report = computeCrossChecksFromSeriesMap(map, {
      mode: "DEMO",
      manualForwardPe: null,
    });
    expect(report.crossChecks.length).toBeGreaterThanOrEqual(5);
    expect(report.erpAudit.trailingErpPct).not.toBeNull();
    expect(report.erpAudit.forwardErpPct).toBeNull();
    expect(report.erpAudit.needsMonthlyReminder).toBe(true);
  });

  it("evaluates all mathematical sanity rules and rejects inverted probabilities", () => {
    const liveMap = buildDemoSeriesMap();
    const histMap = buildDemoHistorySeriesMap();
    const risk = computeCompositeRiskFromSeriesMap(liveMap);
    const calibration = buildCalibrationReport(histMap);
    const analogs = computeAnalogReport(histMap);
    const nearTerm = buildNearTermScenarios({
      pointsMap: liveMap,
      calibration,
      analogs,
      riskResult: risk,
    });

    const passing = evaluateModelSanityRules({
      riskResult: risk,
      coreScore: calibration.currentCoreScore,
      calibration,
      nearTerm,
    });
    expect(passing.passedAll).toBe(true);
    expect(passing.failedCount).toBe(0);

    // Invert a calibration cell (20% drop probability > 10% drop probability at 3m)
    const brokenCalibration = structuredClone(calibration);
    const activeBucket = brokenCalibration.buckets.find(
      (b) => b.bucketId === brokenCalibration.currentBucketId
    )!;
    const cell10 = activeBucket.cells.find((c) => c.horizon === "3m" && c.thresholdPct === 10)!;
    const cell20 = activeBucket.cells.find((c) => c.horizon === "3m" && c.thresholdPct === 20)!;
    cell20.tiltedProbPct = cell10.tiltedProbPct + 12;

    const failing = evaluateModelSanityRules({
      riskResult: risk,
      coreScore: calibration.currentCoreScore,
      calibration: brokenCalibration,
      nearTerm,
    });
    expect(failing.passedAll).toBe(false);
    expect(failing.failedCount).toBeGreaterThanOrEqual(1);
  });

  it("computes deterministic data snapshot hashes that change when inputs change", () => {
    const map = buildDemoSeriesMap();
    const h1 = computeDataSnapshotHash(map, BALANCED_WEIGHTS, undefined, 0);
    const h2 = computeDataSnapshotHash(map, BALANCED_WEIGHTS, undefined, 0);
    const h3 = computeDataSnapshotHash(map, BALANCED_WEIGHTS, undefined, 0.25);
    expect(h1).toHaveLength(16);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
