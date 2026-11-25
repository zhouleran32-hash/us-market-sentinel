import type { MediumTermWeightMap } from "@/lib/scenarios/types";

export const DEFAULT_MEDIUM_TERM_WEIGHTS: MediumTermWeightMap = {
  soft_landing: {
    benign_credit: 1.0,
    benign_vol: 0.9,
    no_recession_trigger: 1.1,
    positive_trend: 0.9,
  },
  rate_shock: {
    rising_10y_yield: 1.2,
    sticky_inflation: 1.0,
    tight_real_yield: 1.0,
    hawkish_fed_gap: 0.8,
  },
  sector_credit_unwind: {
    stretched_cape: 1.1,
    narrow_top10_breadth: 1.0,
    hy_credit_widening: 1.2,
    qqq_overextension: 0.8,
  },
  stagflation_grind: {
    oil_supply_shock: 1.1,
    elevated_cpi_yoy: 1.1,
    labor_cooling: 1.0,
    inverted_or_flat_curve: 0.8,
  },
  policy_pivot_rally: {
    fed_easing_priced: 1.1,
    growth_cooling_not_breaking: 0.9,
    falling_real_yields: 1.0,
    contained_credit_stress: 0.9,
  },
};

export interface StructuralScenarioDefinition {
  id: string;
  defaultTitle: string;
  historicalSpanLabel: string;
  startYear: number;
  endYear: number;
  defaultDescription: string;
}

export const DEFAULT_STRUCTURAL_SCENARIOS: StructuralScenarioDefinition[] = [
  {
    id: "ai_capex_boom",
    defaultTitle: "Productivity & Capex Boom (1982–1999 Archetype)",
    historicalSpanLabel: "1982–1999",
    startYear: 1982,
    endYear: 1999,
    defaultDescription:
      "Disinflationary efficiency gains and capital-investment cycle lift corporate profitability even as starting multiples begin modest and expand steadily.",
  },
  {
    id: "valuation_mean_reversion",
    defaultTitle: "Valuation Mean-Reversion Lost Decade (2000–2012)",
    historicalSpanLabel: "2000–2012",
    startYear: 2000,
    endYear: 2012,
    defaultDescription:
      "Starting CAPE in the upper decile compresses gradually toward historical norms through two recessions, leaving 10-year real index returns compressed despite nominal GDP growth.",
  },
  {
    id: "fiscal_inflation_era",
    defaultTitle: "Sticky Inflation & High-Rate Regime (1966–1982)",
    historicalSpanLabel: "1966–1982",
    startYear: 1966,
    endYear: 1982,
    defaultDescription:
      "Recurring commodity shocks, persistent fiscal deficits, and stop-go tightening keep real discount rates unstable and compress equity real purchasing power.",
  },
  {
    id: "qe_disinflation_meltup",
    defaultTitle: "Low-Rate Liquidity Expansion (2009–2021)",
    historicalSpanLabel: "2009–2021",
    startYear: 2009,
    endYear: 2021,
    defaultDescription:
      "Abundant liquidity, subdued inflation, and falling real yields support prolonged multiple expansion and rapid recovery from periodic selloffs.",
  },
  {
    id: "deleveraging_depression",
    defaultTitle: "Private Debt Deleveraging Shock (1929–1939)",
    historicalSpanLabel: "1929–1939",
    startYear: 1929,
    endYear: 1939,
    defaultDescription:
      "Severe credit contraction and forced balance-sheet repair produce extreme left-tail volatility and multi-year recovery times before stabilization.",
  },
];

export const DEFAULT_STRESS_SHOCKS = {
  hyOasDeltaBps: 0,
  vixDeltaPts: 0,
  yield10yDeltaBps: 0,
  oilDeltaPct: 0,
  unrateDeltaPp: 0,
  capeShockPct: 0,
} as const;
