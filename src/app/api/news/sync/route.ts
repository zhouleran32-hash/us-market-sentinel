import { NextResponse } from "next/server";
import { getAppMode } from "@/lib/mode";
import {
  generateAndSaveDailyBriefing,
  loadNewsDashboardPayload,
  runNewsIngestionPipeline,
} from "@/lib/news/pipeline";
import { computeAndSaveRiskSnapshot, getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle, refreshPhase4ScenariosSnapshot } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

export async function POST() {
  if (getAppMode().mode === "DEMO") {
    const payload = loadNewsDashboardPayload();
    return NextResponse.json({
      ok: true,
      mode: "DEMO",
      fetchedCount: payload.stories.length,
      dedupedCount: payload.stories.length,
      newlyClassifiedCount: 0,
      payload,
    });
  }

  const syncRes = await runNewsIngestionPipeline();
  const riskSnap = computeAndSaveRiskSnapshot();
  const tilt = Math.max(-0.35, Math.min(0.35, syncRes.payload.overlay.cappedOverlayPts * 0.45));
  refreshPhase4ScenariosSnapshot({
    newsOverlay: syncRes.payload.overlay.cappedOverlayPts,
    newsTiltLogit: tilt,
  });

  if (!syncRes.payload.briefing) {
    await generateAndSaveDailyBriefing({
      risk: getRiskDashboardPayload(),
      scenarios: getPhase4CachedBundle(),
      news: syncRes.payload,
      kind: "morning",
    });
  }

  return NextResponse.json({
    ok: true,
    mode: "LIVE",
    fetchedCount: syncRes.fetchedCount,
    dedupedCount: syncRes.dedupedCount,
    newlyClassifiedCount: syncRes.newlyClassifiedCount,
    compositeScore: riskSnap.compositeScore,
    quantScore: riskSnap.quantScore,
    newsOverlay: riskSnap.newsOverlay,
    payload: loadNewsDashboardPayload(),
  });
}
