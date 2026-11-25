import { NextRequest, NextResponse } from "next/server";
import { getAppMode } from "@/lib/mode";
import { getNewsSettings, getRecentLlmCalls, loadNewsDashboardPayload } from "@/lib/news/pipeline";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const payload = loadNewsDashboardPayload();
  const settings = getNewsSettings();
  const recentLlmCalls = getAppMode().mode === "DEMO" ? [] : getRecentLlmCalls(15);

  const { searchParams } = req.nextUrl;
  const theme = searchParams.get("theme")?.trim() || "";
  const ticker = searchParams.get("ticker")?.trim().toUpperCase() || "";
  const direction = searchParams.get("direction")?.trim() || "";
  const days = Number(searchParams.get("days") || "30");

  const cutoffMs = Number.isFinite(days) && days > 0 ? Date.now() - days * 86_400_000 : 0;

  const filteredStories = payload.stories.filter((s) => {
    if (theme && s.eventType !== theme) return false;
    if (ticker && !s.affectedTickers.includes(ticker)) return false;
    if (direction === "risk_up" && s.directionForEquities >= 0) return false;
    if (direction === "risk_down" && s.directionForEquities <= 0) return false;
    if (direction === "neutral" && s.directionForEquities !== 0) return false;
    if (cutoffMs > 0 && Date.parse(s.publishedAtUtc) < cutoffMs) return false;
    return true;
  });

  return NextResponse.json({
    ...payload,
    stories: filteredStories,
    totalUnfilteredCount: payload.stories.length,
    settings,
    recentLlmCalls,
  });
}
