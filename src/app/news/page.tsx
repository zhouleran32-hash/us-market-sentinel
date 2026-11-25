import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { NewsClient } from "@/components/news/NewsClient";
import { getAppMode } from "@/lib/mode";
import { getNewsSettings, loadNewsDashboardPayload } from "@/lib/news/pipeline";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function NewsPage() {
  const prefs = await getUiPreferences();
  const appMode = getAppMode();
  const payload = loadNewsDashboardPayload();
  const settings = getNewsSettings();

  return (
    <ShellPageWrapper>
      <NewsClient
        initialPayload={payload}
        initialSettings={settings}
        initialMode={appMode.mode}
        timezone={prefs.timezone}
      />
    </ShellPageWrapper>
  );
}
