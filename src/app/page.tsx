import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { buildIndicatorTilesFromSeriesMap, loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode, loadDemoSnapshot } from "@/lib/mode";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [prefs, demoSnapshot] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadDemoSnapshot()),
  ]);
  const appMode = getAppMode();

  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();
  const tiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
  });

  return (
    <ShellPageWrapper>
      <DashboardClient
        initialTiles={tiles}
        initialMode={appMode.mode}
        initialHasFredKey={appMode.hasFredKey}
        timezone={prefs.timezone}
        watchlistPreview={demoSnapshot.watchlistPreview}
      />
    </ShellPageWrapper>
  );
}
