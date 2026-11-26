import { NextResponse } from "next/server";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import {
  buildIndicatorTilesFromSeriesMap,
  getManualValuationInputs,
  loadAllSeriesPointsMap,
} from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { attachRiskToIndicatorTiles, getRiskDashboardPayload } from "@/lib/risk/snapshots";

export async function GET() {
  const appMode = getAppMode();
  const manualValuation = getManualValuationInputs();

  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();

  const baseTiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
    manualValuation,
  });
  const riskPayload = getRiskDashboardPayload();
  const tiles = attachRiskToIndicatorTiles(baseTiles, riskPayload.current);

  return NextResponse.json({
    mode: appMode.mode,
    hasFredKey: appMode.hasFredKey,
    reason: appMode.reason,
    manualValuation,
    tiles,
    fetchedAtUtc: new Date().toISOString(),
  });
}
