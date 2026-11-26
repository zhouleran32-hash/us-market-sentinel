import { AuditClient } from "@/components/audit/AuditClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { getCachedOrComputeDataAudit } from "@/lib/audit/cross-checks";
import { getUiPreferences } from "@/lib/preferences";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { evaluateModelSanityRules, loadLatestSanityAuditReport } from "@/lib/risk/sanity";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

export default async function DataAuditPage() {
  const prefs = await getUiPreferences();
  const audit = getCachedOrComputeDataAudit();
  const risk = getRiskDashboardPayload();
  const storedSanity = loadLatestSanityAuditReport();
  const sanity =
    storedSanity ??
    evaluateModelSanityRules({
      riskResult: risk.current,
      coreScore: getPhase3CachedBundle().calibration.currentCoreScore,
      calibration: getPhase3CachedBundle().calibration,
      nearTerm: getPhase4CachedBundle().nearTerm,
    });

  return (
    <ShellPageWrapper>
      <AuditClient
        initialAudit={audit}
        initialSanity={sanity}
        reproducibility={{
          asOfDate: risk.current.asOfDate,
          dataSnapshotHash: risk.dataSnapshotHash ?? "pending",
          codeVersion: risk.codeVersion ?? "0.1.0",
        }}
        timezone={prefs.timezone}
      />
    </ShellPageWrapper>
  );
}
