import { NextResponse } from "next/server";
import { buildDemoHealthRows } from "@/lib/ingestion/demo-data";
import { loadHealthDashboardData } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getRecentLlmCalls } from "@/lib/news/pipeline";
import { isSchedulerRunning } from "@/lib/scheduler";

export async function GET() {
  const appMode = getAppMode();
  const data = loadHealthDashboardData();

  return NextResponse.json({
    mode: appMode.mode,
    hasFredKey: appMode.hasFredKey,
    schedulerRunning: isSchedulerRunning(),
    providers: appMode.mode === "DEMO" ? buildDemoHealthRows() : data.providers,
    recentLogs: data.recentLogs,
    recentLlmCalls: appMode.mode === "DEMO" ? [] : getRecentLlmCalls(15),
    seriesPointCount: data.seriesPointCount,
    populatedSeriesCount: data.populatedSeriesCount,
    totalCatalogSeries: data.totalCatalogSeries,
    freshnessByProvider: appMode.mode === "DEMO" ? [] : data.freshnessByProvider,
    sanityReport: data.sanityReport,
  });
}
