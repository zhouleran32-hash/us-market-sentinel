import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function RiskPage() {
  return (
    <PhasePlaceholder
      title="Risk Breakdown"
      description="Transparent 0 to 10 composite score breakdown across all nine risk pillars."
      phase={2}
      specSection="2.4"
      plannedFeatures={[
        "Nine category scores (Credit, Valuation, Rates, Volatility, Trend, Macro, Breadth, Liquidity, Energy/Geopolitics)",
        "Indicator-by-indicator normalization, percentile rank, threshold score, and velocity add-on",
        "Confluence (+0.5 / +1.0) and relief (-0.5) adjustments",
        "Interactive 'Show the math' panel so the composite can be checked by hand",
        "'What changed since yesterday / last week' waterfall",
      ]}
    />
  );
}
