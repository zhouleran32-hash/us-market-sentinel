import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function PortfolioPage() {
  return (
    <PhasePlaceholder
      title="Portfolio Stress Test"
      description="Local-only holdings entry, beta estimation, concentration checks, and scenario P&L."
      phase={6}
      specSection="2.9"
      plannedFeatures={[
        "Manual local-only holdings table (ticker, shares, cost basis) with zero brokerage links",
        "1-year daily portfolio beta vs SPY, sector weights, and single-name concentration",
        "Estimated dollar loss across -10%, -20%, and -30% S&P 500 drawdowns and near-term scenarios",
        "Strict privacy boundary: personal holdings never leave SQLite or enter LLM prompts",
      ]}
    />
  );
}
