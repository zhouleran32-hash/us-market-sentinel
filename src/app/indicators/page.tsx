import { IndicatorsClient } from "@/components/indicators/IndicatorsClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import {
  buildIndicatorTilesFromSeriesMap,
  getManualValuationInputs,
  loadAllSeriesPointsMap,
} from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getUiPreferences } from "@/lib/preferences";
import { attachRiskToIndicatorTiles, getRiskDashboardPayload } from "@/lib/risk/snapshots";

export const dynamic = "force-dynamic";

export default async function IndicatorsPage() {
  const prefs = await getUiPreferences();
  const appMode = getAppMode();
  const manual = getManualValuationInputs();
  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();
  const baseTiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
    manualValuation: manual,
  });
  const riskPayload = getRiskDashboardPayload();
  const tiles = attachRiskToIndicatorTiles(baseTiles, riskPayload.current);

  return (
    <ShellPageWrapper>
      <IndicatorsClient
        initialTiles={tiles}
        initialManual={manual}
        mode={appMode.mode}
        timezone={prefs.timezone}
      />
    </ShellPageWrapper>
  );
}
