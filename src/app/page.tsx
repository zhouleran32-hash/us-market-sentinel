import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { buildIndicatorTilesFromSeriesMap, loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode, loadDemoSnapshot } from "@/lib/mode";
import { getNewsSettings, loadNewsDashboardPayload } from "@/lib/news/pipeline";
import { getUiPreferences } from "@/lib/preferences";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { attachRiskToIndicatorTiles, getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [prefs, demoSnapshot] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadDemoSnapshot()),
  ]);
  const appMode = getAppMode();

  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();
  const baseTiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
  });
  const riskPayload = getRiskDashboardPayload();
  const phase3Bundle = getPhase3CachedBundle();
  const phase4Bundle = getPhase4CachedBundle();
  const newsPayload = loadNewsDashboardPayload();
  const newsSettings = getNewsSettings();
  const tiles = attachRiskToIndicatorTiles(baseTiles, riskPayload.current);

  return (
    <ShellPageWrapper>
      <DashboardClient
        initialTiles={tiles}
        initialRisk={riskPayload}
        initialCalibration={phase3Bundle.calibration}
        initialAnalogs={phase3Bundle.analogs}
        initialNearTerm={phase4Bundle.nearTerm}
        initialNews={newsPayload}
        initialNewsOverlayEnabled={newsSettings.overlayEnabled}
        initialMode={appMode.mode}
        initialHasFredKey={appMode.hasFredKey}
        timezone={prefs.timezone}
        watchlistPreview={demoSnapshot.watchlistPreview}
      />
    </ShellPageWrapper>
  );
}
