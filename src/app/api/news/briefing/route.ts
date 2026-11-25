import { NextResponse } from "next/server";
import { generateAndSaveDailyBriefing, loadNewsDashboardPayload } from "@/lib/news/pipeline";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

export async function POST() {
  const risk = getRiskDashboardPayload();
  const scenarios = getPhase4CachedBundle();
  const news = loadNewsDashboardPayload();

  const briefing = await generateAndSaveDailyBriefing({
    risk,
    scenarios,
    news,
    kind: "manual",
  });

  return NextResponse.json({ ok: true, briefing });
}
