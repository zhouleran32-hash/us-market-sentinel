import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { PredictionLogClient } from "@/components/predictions/PredictionLogClient";
import { loadPredictionDashboardPayload } from "@/lib/predictions/engine";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function PredictionLogPage() {
  const [prefs, payload] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadPredictionDashboardPayload()),
  ]);

  return (
    <ShellPageWrapper>
      <PredictionLogClient initialPayload={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
