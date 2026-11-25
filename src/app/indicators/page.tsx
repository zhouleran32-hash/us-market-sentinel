import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function IndicatorsPage() {
  return (
    <PhasePlaceholder
      title="Indicators"
      description="Live and archived series tiles with explicit units, changes, source links, and freshness status."
      phase={1}
      specSection="2.3 & 2.4"
      plannedFeatures={[
        "One tile per market, FRED, CBOE, Shiller, and liquidity indicator",
        "1-day, 1-week, and 1-month deltas plus explicit units (e.g., basis points vs percent)",
        "Mini sparkline chart, warning/danger threshold markers, and Explain popover",
        "Honest N/A and stale badge whenever an upstream source is missing or delayed",
      ]}
    />
  );
}
