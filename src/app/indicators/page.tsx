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

export const dynamic = "force-dynamic";

export default async function IndicatorsPage() {
  const prefs = await getUiPreferences();
  const appMode = getAppMode();
  const manual = getManualValuationInputs();
  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();
  const tiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
  });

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
