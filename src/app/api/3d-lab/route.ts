import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";
import { buildCrashLandscapeScene, buildIvSurfaceScene } from "@/lib/three/scenes-1-to-3";
import { buildPathCloudScene } from "@/lib/three/scenes-4-to-7";
import { loadThreeLabPayload } from "@/lib/three/store";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  axisMode: z.enum(["baa_vix", "cape_vix", "curve_baa"]).optional(),
  ivSymbol: z.enum(["SPY", "QQQ"]).optional(),
  pathSource: z.enum(["montecarlo", "analogs"]).optional(),
  ivShiftPct: z.coerce.number().min(-15).max(30).optional(),
  riskFreeRatePct: z.coerce.number().min(0).max(15).optional(),
  scene: z.enum(["all", "crash-landscape", "iv-surface", "path-cloud"]).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const parsed = QuerySchema.safeParse({
      axisMode: sp.get("axisMode") ?? undefined,
      ivSymbol: sp.get("ivSymbol") ?? undefined,
      pathSource: sp.get("pathSource") ?? undefined,
      ivShiftPct: sp.get("ivShiftPct") ?? undefined,
      riskFreeRatePct: sp.get("riskFreeRatePct") ?? undefined,
      scene: sp.get("scene") ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid 3D Lab parameters", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const q = parsed.data;
    const mode = getAppMode().mode;
    const map = mode === "DEMO" ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap();

    if (q.scene === "crash-landscape") {
      return NextResponse.json({
        scene1: buildCrashLandscapeScene(map, q.axisMode ?? "baa_vix"),
      });
    }

    if (q.scene === "iv-surface") {
      const spx = map.get("yahoo:^GSPC") ?? [];
      const spy = map.get("yahoo:SPY") ?? [];
      const qqq = map.get("yahoo:QQQ") ?? [];
      const vix = map.get("fred:VIXCLS") ?? map.get("cboe:VIX") ?? map.get("yahoo:^VIX") ?? [];
      const sym = q.ivSymbol ?? "SPY";
      const spot =
        sym === "QQQ"
          ? (qqq[qqq.length - 1]?.value ?? 510)
          : (spy[spy.length - 1]?.value ?? Math.round((spx[spx.length - 1]?.value ?? 6000) / 10));
      const scene2 = await buildIvSurfaceScene({
        symbol: sym,
        fallbackSpotPrice: spot,
        fallbackVixPct: vix[vix.length - 1]?.value ?? 18.5,
        asOfDate:
          spx[spx.length - 1]?.observedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      });
      return NextResponse.json({ scene2 });
    }

    if (q.scene === "path-cloud") {
      const phase3 = getPhase3CachedBundle();
      const phase4 = getPhase4CachedBundle();
      return NextResponse.json({
        scene4: buildPathCloudScene({
          pointsMap: map,
          scenarios: phase4,
          analogs: phase3.analogs,
          pathSource: q.pathSource ?? "montecarlo",
        }),
      });
    }

    const payload = await loadThreeLabPayload({
      axisMode: q.axisMode,
      ivSymbol: q.ivSymbol,
      pathSource: q.pathSource,
      ivShiftPct: q.ivShiftPct,
      riskFreeRatePct: q.riskFreeRatePct,
    });
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute 3D scene" },
      { status: 500 }
    );
  }
}
