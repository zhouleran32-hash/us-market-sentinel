import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function MethodologyPage() {
  return (
    <PhasePlaceholder
      title="Methodology & Calibration"
      description="Historical model calibration, reliability curves, ROC/AUC diagnostics, and sample-size warnings."
      phase={3}
      specSection="2.5"
      plannedFeatures={[
        "Core 25-year+ indicator model evaluated strictly with expanding windows (zero look-ahead)",
        "Empirical reliability (calibration) chart comparing predicted vs realized drawdown frequencies",
        "ROC/AUC diagnostic for >=15% drops within 6 months, typical lead time, and false-positive rate",
        "Block-bootstrap confidence ranges and independent-episode counts per risk bucket",
      ]}
    />
  );
}
