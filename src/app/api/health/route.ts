import { NextResponse } from "next/server";
import { buildDemoHealthRows } from "@/lib/ingestion/demo-data";
import { loadHealthDashboardData } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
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
    seriesPointCount: data.seriesPointCount,
    populatedSeriesCount: data.populatedSeriesCount,
    totalCatalogSeries: data.totalCatalogSeries,
  });
}
