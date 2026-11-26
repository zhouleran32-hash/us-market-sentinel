import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { NewsClient } from "@/components/news/NewsClient";
import { getAppMode } from "@/lib/mode";
import { getNewsSettings, loadNewsDashboardPayload } from "@/lib/news/pipeline";
import { getUiPreferences } from "@/lib/preferences";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";

export const dynamic = "force-dynamic";

export default async function NewsPage() {
  const prefs = await getUiPreferences();
  const appMode = getAppMode();
  const payload = loadNewsDashboardPayload();
  const settings = getNewsSettings();
  const riskPayload = getRiskDashboardPayload();

  return (
    <ShellPageWrapper>
      <NewsClient
        initialPayload={payload}
        initialSettings={settings}
        initialMode={appMode.mode}
        timezone={prefs.timezone}
        currentCompositeScore={riskPayload.current.compositeScore}
      />
    </ShellPageWrapper>
  );
}
