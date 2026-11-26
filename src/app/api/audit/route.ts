import { NextResponse } from "next/server";
import { getCachedOrComputeDataAudit, runAndStoreDataAudit } from "@/lib/audit/cross-checks";
import {
  evaluateModelSanityRules,
  loadLatestSanityAuditReport,
  saveSanityAuditReport,
} from "@/lib/risk/sanity";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export async function GET() {
  const audit = getCachedOrComputeDataAudit();
  const sanity = loadLatestSanityAuditReport();
  const risk = getRiskDashboardPayload();

  return NextResponse.json({
    audit,
    sanity,
    reproducibility: {
      asOfDate: risk.current.asOfDate,
      dataSnapshotHash: risk.dataSnapshotHash ?? "pending",
      codeVersion: risk.codeVersion ?? "0.1.0",
    },
  });
}

export async function POST() {
  const audit = await runAndStoreDataAudit({ fetchLiveStooq: true });
  const risk = getRiskDashboardPayload();
  const phase3 = getPhase3CachedBundle();
  const phase4 = getPhase4CachedBundle();

  const sanity = evaluateModelSanityRules({
    riskResult: risk.current,
    coreScore: phase3.calibration.currentCoreScore,
    calibration: phase3.calibration,
    nearTerm: phase4.nearTerm,
  });
  saveSanityAuditReport(sanity);

  return NextResponse.json({
    audit,
    sanity,
    reproducibility: {
      asOfDate: risk.current.asOfDate,
      dataSnapshotHash: risk.dataSnapshotHash ?? "pending",
      codeVersion: risk.codeVersion ?? "0.1.0",
    },
  });
}
