import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function PredictionLogPage() {
  return (
    <PhasePlaceholder
      title="Prediction Log & Journal"
      description="Daily recorded model forecasts, automatic outcome resolution, Brier scores, and personal journal."
      phase={7}
      specSection="2.12"
      plannedFeatures={[
        "Daily US-close snapshot of composite score, base/tilted probabilities, and SPY/QQQ levels",
        "Automatic outcome resolution when 1, 3, 6, and 12-month horizons expire",
        "Brier scores, hit rates by horizon, and realized vs predicted calibration chart",
        "Private local prediction journal to benchmark your own calls against the model",
      ]}
    />
  );
}
