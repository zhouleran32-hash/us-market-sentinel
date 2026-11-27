import { describe, expect, it } from "vitest";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { computeAnalogReport } from "@/lib/risk/analogs";
import { detectHistoricalCrashEpisodes } from "@/lib/risk/episodes";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";
import {
  buildCrashLandscapeScene,
  buildIvSurfaceScene,
  buildYieldCurveScene,
  jacobiEigenSymmetric,
  MIN_SURFACE_CELL_OBS,
} from "@/lib/three/scenes-1-to-3";
import {
  buildCouplingBarsScene,
  buildOptionSurfaceScene,
  buildPathCloudScene,
  buildPhaseSpaceScene,
} from "@/lib/three/scenes-4-to-7";
import { buildDefaultPayoffSurfacePreset } from "@/lib/three/payoff-preset";

describe("3D Lab mathematical surface builders & masking invariants", () => {
  it("never extrapolates Crash-Probability Landscape cells below 15 historical observations", () => {
    const map = buildDemoHistorySeriesMap();
    const scene1 = buildCrashLandscapeScene(map, "baa_vix");

    expect(scene1.sourceTag).toBe("MARKET + MODEL");
    expect(scene1.cells.length).toBe(scene1.nx * scene1.ny);
    expect(scene1.nx).toBeLessThanOrEqual(80);
    expect(scene1.ny).toBeLessThanOrEqual(80);
    expect(scene1.maskedCount).toBeGreaterThan(0);

    // Every sparse cell (< 15 weekly observations) MUST have z === null and masked === true
    for (const cell of scene1.cells) {
      if (cell.obsCount < MIN_SURFACE_CELL_OBS) {
        expect(cell.masked).toBe(true);
        expect(cell.z).toBeNull();
      } else {
        expect(cell.masked).toBe(false);
        expect(cell.z).not.toBeNull();
        expect(cell.z!).toBeGreaterThanOrEqual(0);
        expect(cell.z!).toBeLessThanOrEqual(100);
      }
    }
    expect(scene1.trajectory60d.length).toBeGreaterThan(10);
  });

  it("computes Yield Curve Surface + Level/Slope/Curvature PCA with 100% total variance accounted for", () => {
    const map = buildDemoHistorySeriesMap();
    const scene3 = buildYieldCurveScene(map);

    expect(scene3.sourceTag).toBe("MARKET");
    expect(scene3.tenors.length).toBe(11);
    expect(scene3.pcaFactors.length).toBe(3);
    expect(scene3.invertedDateIndices.length).toBeGreaterThan(0);

    const { eigenvalues } = jacobiEigenSymmetric([
      [2, 0.4, 0.1],
      [0.4, 1.5, -0.2],
      [0.1, -0.2, 0.8],
    ]);
    expect(eigenvalues[0]).toBeGreaterThan(eigenvalues[1]!);
    expect(eigenvalues[1]).toBeGreaterThan(eigenvalues[2]!);
    const eigSum = eigenvalues.reduce((s, v) => s + v, 0);
    expect(eigSum).toBeCloseTo(4.3, 4);
  });

  it("labels DEMO / unavailable option chain Scene 2 clearly as MODEL (Heston illustration)", async () => {
    process.env.APP_MODE = "demo";
    const scene2 = await buildIvSurfaceScene({
      symbol: "SPY",
      fallbackSpotPrice: 600,
      fallbackVixPct: 18,
      asOfDate: "2026-11-25",
    });

    expect(scene2.sourceTag).toBe("MODEL");
    expect(scene2.isHestonFallback).toBe(true);
    expect(scene2.skew25DeltaPct).toBeGreaterThan(0);
    expect(scene2.cells.length).toBe(scene2.nx * scene2.ny);
  });

  it("builds Scene 4 Path Cloud, Scene 5 Coupling Bars, Scene 6 Phase Space, and Scene 7 Option Value Surface cleanly", () => {
    process.env.APP_MODE = "demo";
    const map = buildDemoHistorySeriesMap();
    const analogs = computeAnalogReport(map);
    const episodes = detectHistoricalCrashEpisodes(map);
    const scenarios = getPhase4CachedBundle();

    const scene4 = buildPathCloudScene({
      pointsMap: map,
      scenarios,
      analogs,
      pathSource: "montecarlo",
    });
    expect(scene4.sourceTag).toBe("MODEL");
    expect(scene4.cells.every((c) => (c.z ?? -1) >= 0)).toBe(true);
    expect(scene4.touchPlanesPct).toEqual([-10, -20, -30]);

    const scene5 = buildCouplingBarsScene(map);
    expect(scene5.sourceTag).toBe("MARKET");
    expect(scene5.sectors.length).toBe(11);
    expect(scene5.frames.length).toBeGreaterThan(5);
    const lastMat = scene5.frames[scene5.frames.length - 1]!.matrix;
    expect(lastMat[0]![0]).toBe(1);
    expect(lastMat[0]![1]).toBe(lastMat[1]![0]);

    const scene6 = buildPhaseSpaceScene({
      pointsMap: map,
      analogs,
      crashEpisodes: episodes.map((e) => ({
        label: e.label,
        peakDate: e.peakDate,
        troughDate: e.troughDate,
      })),
    });
    expect(scene6.sourceTag).toBe("MARKET");
    expect(scene6.points.length).toBeGreaterThan(200);
    expect(scene6.points.every((p) => p.drawdownPct <= 0)).toBe(true);

    const preset = buildDefaultPayoffSurfacePreset(590);
    const scene7 = buildOptionSurfaceScene({
      symbol: preset.symbol,
      strategyLabel: preset.label,
      spotPrice: preset.spotPrice,
      underlyingShares: preset.underlyingShares,
      legs: preset.legs,
      ivShiftPct: 3,
      riskFreeRatePct: 4.3,
    });
    expect(scene7.sourceTag).toBe("MODEL");
    expect(scene7.cells.length).toBe(scene7.nx * scene7.ny);
    expect(scene7.breakevenCurve.length).toBeGreaterThan(0);
  }, 15_000);
});
