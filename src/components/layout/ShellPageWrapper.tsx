import * as React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getAppMode } from "@/lib/mode";
import { getUiPreferences } from "@/lib/preferences";
import { getUsMarketStatus } from "@/lib/time/market-hours";

export async function ShellPageWrapper({ children }: { children: React.ReactNode }) {
  const [prefs, appMode] = await Promise.all([getUiPreferences(), Promise.resolve(getAppMode())]);
  const now = new Date();
  const marketStatus = getUsMarketStatus(now);

  return (
    <AppShell
      initialTimezone={prefs.timezone}
      initialTheme={prefs.theme}
      initialDetailMode={prefs.detailMode}
      initialServerUtc={now.toISOString()}
      appMode={appMode}
      marketStatus={marketStatus}
    >
      {children}
    </AppShell>
  );
}
