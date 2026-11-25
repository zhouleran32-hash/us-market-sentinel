import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { RiskBreakdownClient } from "@/components/risk/RiskBreakdownClient";
import { getUiPreferences } from "@/lib/preferences";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";

export const dynamic = "force-dynamic";

export default async function RiskPage() {
  const prefs = await getUiPreferences();
  const riskPayload = getRiskDashboardPayload();

  return (
    <ShellPageWrapper>
      <RiskBreakdownClient initialRisk={riskPayload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
