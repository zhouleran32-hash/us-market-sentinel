import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { StrategyLabClient } from "@/components/strategies/StrategyLabClient";
import { getUiPreferences } from "@/lib/preferences";
import { runStrategyBacktest } from "@/lib/strategies/engine";

export const dynamic = "force-dynamic";

export default async function StrategyLabPage() {
  const [prefs, initialData] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(
      runStrategyBacktest({
        asset: "SPY",
        ruleId: "sma_200",
        txCostBps: 5,
        slippageBps: 0,
      })
    ),
  ]);

  return (
    <ShellPageWrapper>
      <StrategyLabClient initialData={initialData} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
