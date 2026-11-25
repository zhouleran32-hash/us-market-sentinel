import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { ScenariosClient } from "@/components/scenarios/ScenariosClient";
import { getSqlite } from "@/db";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import {
  getPhase4CachedBundle,
  getScenarioCustomizationSettings,
  getScenarioHistory,
} from "@/lib/scenarios/snapshots";
import { evaluateStressScenario } from "@/lib/scenarios/stress-lab";
import { DEFAULT_STRESS_SHOCKS } from "@/config/scenarios";

export const dynamic = "force-dynamic";

export default function ScenariosPage() {
  const appMode = getAppMode();
  const isDemo = appMode.mode === "DEMO";

  const bundle = getPhase4CachedBundle();
  const history = getScenarioHistory({ limit: 60 });
  const phase3 = getPhase3CachedBundle();
  const pointsMap = isDemo ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap(getSqlite());
  const baseRisk = computeCompositeRiskFromSeriesMap(pointsMap, { asOfDate: bundle.asOfDate });
  const { mediumWeights } = getScenarioCustomizationSettings();

  const initialStressBaseline = evaluateStressScenario({
    pointsMap,
    baseRisk,
    calibration: phase3.calibration,
    analogs: phase3.analogs,
    shocks: { ...DEFAULT_STRESS_SHOCKS },
    mediumWeights,
    asOfDate: bundle.asOfDate,
  });

  return (
    <ShellPageWrapper>
      <ScenariosClient
        initialBundle={bundle}
        initialHistory={history}
        initialStressBaseline={initialStressBaseline}
        initialMode={appMode.mode}
      />
    </ShellPageWrapper>
  );
}
