import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { AlertsClient } from "@/components/alerts/AlertsClient";
import { loadAlertsDashboardPayload } from "@/lib/alerts/engine";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const [prefs, payload] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadAlertsDashboardPayload()),
  ]);

  return (
    <ShellPageWrapper>
      <AlertsClient initialPayload={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
