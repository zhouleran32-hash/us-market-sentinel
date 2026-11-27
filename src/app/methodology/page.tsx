import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { MethodologyClient } from "@/components/methodology/MethodologyClient";
import { getAppMode } from "@/lib/mode";
import {
  evaluateQuantPromotion,
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
} from "@/lib/quant/promotion";
import { CORE_INDICATOR_SPECS } from "@/lib/risk/core-model";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";

export const dynamic = "force-dynamic";

export default function MethodologyPage() {
  const mode = getAppMode();
  const bundle = getPhase3CachedBundle();
  const promoSettings = getQuantPromotionSettings();
  const quantPromotion = evaluateQuantPromotion({
    runsMap: loadLatestQuantRunsMap(),
    allowValidatedQuantSignals: promoSettings.allowValidatedQuantSignals,
  });

  return (
    <ShellPageWrapper>
      <MethodologyClient
        mode={mode.mode}
        calibration={bundle.calibration}
        coreSpecs={CORE_INDICATOR_SPECS}
        quantPromotion={quantPromotion}
      />
    </ShellPageWrapper>
  );
}
