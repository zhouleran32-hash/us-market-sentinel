import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { MethodologyClient } from "@/components/methodology/MethodologyClient";
import { getAppMode } from "@/lib/mode";
import { CORE_INDICATOR_SPECS } from "@/lib/risk/core-model";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";

export const dynamic = "force-dynamic";

export default function MethodologyPage() {
  const mode = getAppMode();
  const bundle = getPhase3CachedBundle();

  return (
    <ShellPageWrapper>
      <MethodologyClient
        mode={mode.mode}
        calibration={bundle.calibration}
        coreSpecs={CORE_INDICATOR_SPECS}
      />
    </ShellPageWrapper>
  );
}
