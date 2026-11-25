import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function HealthPage() {
  return (
    <PhasePlaceholder
      title="System & Provider Health"
      description="Live status, last success/failure, circuit breakers, and LLM usage tracking per data provider."
      phase={1}
      specSection="2.2 & 2.13"
      plannedFeatures={[
        "Last successful fetch, last error, and staleness status for FRED, Yahoo, Stooq, CBOE, Shiller, EDGAR, Tradier, and RSS",
        "Circuit breaker state and manual per-source refresh triggers",
        "LLM API call log showing token counts, cost estimates, validation pass/fail, and daily budget cap",
        "SQLite backup status and database size metrics",
      ]}
    />
  );
}
