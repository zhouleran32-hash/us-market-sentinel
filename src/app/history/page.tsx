import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function HistoryPage() {
  return (
    <PhasePlaceholder
      title="History & Analogs"
      description="Long-history crash episode library and 'Are conditions similar?' analog comparisons."
      phase={3}
      specSection="2.6"
      plannedFeatures={[
        "Automatic detection of every >=15% S&P 500 drawdown since 1950 (plus Shiller 1871+ context)",
        "Seeded editable notes for 1929, 1973-74, 1987, 2000-02, 2007-09, 2011, 2018 Q4, 2020, 2022, and 2025",
        "Side-by-side 'Are conditions similar?' vector comparison against past market peaks",
        "No-look-ahead weighted Euclidean analog finder with 60-trading-day spacing and forward paths",
      ]}
    />
  );
}
