import { HealthClient } from "@/components/health/HealthClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { buildDemoHealthRows } from "@/lib/ingestion/demo-data";
import { loadHealthDashboardData } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getRecentLlmCalls } from "@/lib/news/pipeline";
import { getUiPreferences } from "@/lib/preferences";
import { isSchedulerRunning } from "@/lib/scheduler";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const prefs = await getUiPreferences();
  const appMode = getAppMode();
  const data = loadHealthDashboardData();

  return (
    <ShellPageWrapper>
      <HealthClient
        initialData={{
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
        }}
        timezone={prefs.timezone}
      />
    </ShellPageWrapper>
  );
}
