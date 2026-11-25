import { NextResponse } from "next/server";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import {
  buildIndicatorTilesFromSeriesMap,
  getManualValuationInputs,
  loadAllSeriesPointsMap,
} from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";

export async function GET() {
  const appMode = getAppMode();
  const manualValuation = getManualValuationInputs();

  const pointsMap = appMode.mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap();

  const tiles = buildIndicatorTilesFromSeriesMap(pointsMap, {
    hasFredKey: appMode.mode === "DEMO" ? true : appMode.hasFredKey,
  });

  return NextResponse.json({
    mode: appMode.mode,
    hasFredKey: appMode.hasFredKey,
    reason: appMode.reason,
    manualValuation,
    tiles,
    fetchedAtUtc: new Date().toISOString(),
  });
}
