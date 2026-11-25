import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function ScenariosPage() {
  return (
    <PhasePlaceholder
      title="Scenarios & Stress Lab"
      description="Near-term (1–3m), medium-term (6–12m), and far-future (2–10y) scenarios, fan charts, and live shock sliders."
      phase={4}
      specSection="2.7"
      plannedFeatures={[
        "5 exclusive & exhaustive near-term scenarios summing to 100% with 'how we got X%' drilldown",
        "5 medium-term narrative scenarios wired to live early-warning driver checklists",
        "CAPE-decile far-future base rates from 1871+ Shiller data (never hard-coded)",
        "Analog resampling & 10,000-path two-regime Monte Carlo fan charts for S&P 500 and QQQ",
        "Interactive Stress Lab sliders and Reverse Stress Test solver (composite > 9)",
      ]}
    />
  );
}
