import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { buildDefaultPayoffSurfacePreset } from "@/lib/three/payoff-preset";
import { getHistoryEpisodesPayload, getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";
import {
  buildCrashLandscapeScene,
  buildIvSurfaceScene,
  buildYieldCurveScene,
} from "@/lib/three/scenes-1-to-3";
import {
  buildCouplingBarsScene,
  buildOptionSurfaceScene,
  buildPathCloudScene,
  buildPhaseSpaceScene,
} from "@/lib/three/scenes-4-to-7";
import type {
  LandscapeAxisMode,
  Scene1CrashLandscapeData,
  Scene2IvSurfaceData,
  Scene3YieldCurveData,
  Scene4PathCloudData,
  Scene5CouplingBarsData,
  Scene6PhaseSpaceData,
  Scene7OptionSurfaceData,
} from "@/lib/three/types";

export interface ThreeLabPayload {
  mode: "DEMO" | "LIVE";
  scene1: Scene1CrashLandscapeData;
  scene2: Scene2IvSurfaceData;
  scene3: Scene3YieldCurveData;
  scene4: Scene4PathCloudData;
  scene5: Scene5CouplingBarsData;
  scene6: Scene6PhaseSpaceData;
  scene7: Scene7OptionSurfaceData;
}

function getActiveSeriesMap() {
  const mode = getAppMode().mode;
  const map = mode === "DEMO" ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap();
  return { mode, map };
}

export async function loadThreeLabPayload(options?: {
  axisMode?: LandscapeAxisMode;
  ivSymbol?: "SPY" | "QQQ";
  pathSource?: "montecarlo" | "analogs";
  ivShiftPct?: number;
  riskFreeRatePct?: number;
}): Promise<ThreeLabPayload> {
  const axisMode = options?.axisMode ?? "baa_vix";
  const ivSymbol = options?.ivSymbol ?? "SPY";
  const pathSource = options?.pathSource ?? "montecarlo";
  const ivShiftPct = options?.ivShiftPct ?? 0;
  const riskFreeRatePct = options?.riskFreeRatePct ?? 4.3;

  const { mode, map } = getActiveSeriesMap();
  const phase3 = getPhase3CachedBundle();
  const historyPayload = getHistoryEpisodesPayload();
  const phase4 = getPhase4CachedBundle();

  const spx = map.get("yahoo:^GSPC") ?? [];
  const spy = map.get("yahoo:SPY") ?? [];
  const qqq = map.get("yahoo:QQQ") ?? [];
  const vix = map.get("fred:VIXCLS") ?? map.get("cboe:VIX") ?? map.get("yahoo:^VIX") ?? [];
  const fallbackVix = vix[vix.length - 1]?.value ?? 18.5;
  const fallbackSpot =
    ivSymbol === "QQQ"
      ? (qqq[qqq.length - 1]?.value ?? 510)
      : (spy[spy.length - 1]?.value ?? Math.round((spx[spx.length - 1]?.value ?? 6000) / 10));
  const asOfDate = spx[spx.length - 1]?.observedAt.slice(0, 10) ?? phase4.asOfDate;

  const scene1 = buildCrashLandscapeScene(map, axisMode);
  const scene2 = await buildIvSurfaceScene({
    symbol: ivSymbol,
    fallbackSpotPrice: fallbackSpot,
    fallbackVixPct: fallbackVix,
    asOfDate,
  });
  const scene3 = buildYieldCurveScene(map);
  const scene4 = buildPathCloudScene({
    pointsMap: map,
    scenarios: phase4,
    analogs: phase3.analogs,
    pathSource,
  });
  const scene5 = buildCouplingBarsScene(map);
  const scene6 = buildPhaseSpaceScene({
    pointsMap: map,
    analogs: phase3.analogs,
    crashEpisodes: historyPayload.episodes.map((e) => ({
      label: e.label,
      peakDate: e.peakDate,
      troughDate: e.troughDate,
    })),
  });

  const preset = buildDefaultPayoffSurfacePreset(
    spy[spy.length - 1]?.value ?? Math.round((spx[spx.length - 1]?.value ?? 5900) / 10)
  );
  const scene7 = buildOptionSurfaceScene({
    symbol: preset.symbol,
    strategyLabel: preset.label,
    spotPrice: preset.spotPrice,
    underlyingShares: preset.underlyingShares,
    legs: preset.legs,
    ivShiftPct,
    riskFreeRatePct,
    asOfDate,
  });

  return {
    mode,
    scene1,
    scene2,
    scene3,
    scene4,
    scene5,
    scene6,
    scene7,
  };
}
