import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function OpportunitiesPage() {
  return (
    <PhasePlaceholder
      title="Opportunities & Payoff Lab"
      description="Regime-tilted stock screener, defined-risk options ideas, hedge assistant, and offline Payoff Lab."
      phase={6}
      specSection="2.9"
      plannedFeatures={[
        "7-factor stock screener across S&P 100 + watchlist with regime-aware weighting and fragility flags",
        "Defined-risk options templates only (Level 1 default; no naked shorts or 0DTE anywhere)",
        "Black-Scholes Greeks, breakevens, probability of profit, and scenario-weighted P&L",
        "Standalone Payoff Lab (up to 4 manual legs) working completely offline with zero feeds",
        "Automatic defensive shift or 'no good opportunities right now' when market risk is elevated",
      ]}
    />
  );
}
