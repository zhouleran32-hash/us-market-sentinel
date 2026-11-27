import { z } from "zod";

export const STRATEGY_RULE_IDS = [
  "buy_and_hold",
  "sma_200",
  "sma_50_200",
  "rsi_14_reentry",
  "core_risk_threshold",
  "vix_spike_buy",
] as const;

export type StrategyRuleId = (typeof STRATEGY_RULE_IDS)[number];

export const StrategyBacktestInputSchema = z.object({
  asset: z.enum(["SPY", "QQQ"]).default("SPY"),
  ruleId: z.enum(STRATEGY_RULE_IDS).default("sma_200"),
  txCostBps: z.number().min(0).max(100).default(5),
  slippageBps: z.number().min(0).max(50).default(0),
  param1: z.number().optional(),
  param2: z.number().optional(),
});

export type StrategyBacktestInput = z.infer<typeof StrategyBacktestInputSchema>;

export interface StrategyPerformanceMetrics {
  cagrPct: number;
  volatilityPct: number;
  maxDrawdownPct: number;
  sharpe: number;
  sortino: number;
  timeInMarketPct: number;
  tradeCount: number;
  worst12mReturnPct: number | null;
  annualTurnoverPct: number;
  totalReturnPct: number;
  taxDragWarning: string | null;
}

export interface StrategyEquityPoint {
  date: string;
  strategyEquity: number;
  buyHoldEquity: number;
  strategyDrawdownPct: number;
  buyHoldDrawdownPct: number;
  inPosition: boolean;
  segment: "in_sample" | "out_of_sample";
}

export interface WalkForwardFoldResult {
  foldIndex: number;
  trainRange: string;
  testRange: string;
  selectedParamsLabel: string;
  inSampleSharpe: number;
  outOfSampleCagrPct: number;
  buyHoldOosCagrPct: number;
  outOfSampleSharpe: number;
  outOfSampleMaxDrawdownPct: number;
}

export interface ParameterHeatmapCell {
  param1Label: string;
  param2Label: string;
  param1Val: number;
  param2Val: number;
  sharpe: number;
  cagrPct: number;
  maxDrawdownPct: number;
  excessCagrVsBuyHoldPct: number;
}

export interface StrategyRuleMeta {
  id: StrategyRuleId;
  name: string;
  shortDesc: string;
  param1Label: string;
  param1Default: number;
  param1Min: number;
  param1Max: number;
  param1Step: number;
  param1Unit: string;
  param2Label: string;
  param2Default: number;
  param2Min: number;
  param2Max: number;
  param2Step: number;
  param2Unit: string;
}

export interface StrategyBacktestPayload {
  mode: "DEMO" | "LIVE";
  asset: "SPY" | "QQQ";
  ruleMeta: StrategyRuleMeta;
  allRules: StrategyRuleMeta[];
  txCostBps: number;
  slippageBps: number;
  dataWindowStart: string;
  dataWindowEnd: string;
  oosWindowStart: string;
  totalTradingDays: number;
  seriesDescription: string;
  cashYieldNote: string;
  honestyBanner: string;
  combinationsTestedCount: number;
  /** Out-of-sample walk-forward metrics vs Buy & Hold over exact OOS dates */
  outOfSampleMetrics: StrategyPerformanceMetrics;
  buyHoldOosMetrics: StrategyPerformanceMetrics;
  /** Default-parameter full-history metrics vs Buy & Hold over full history */
  fullSampleDefaultMetrics: StrategyPerformanceMetrics;
  buyHoldFullMetrics: StrategyPerformanceMetrics;
  /** Downsampled equity & drawdown chart points cleanly tagged in_sample vs out_of_sample */
  equityCurve: StrategyEquityPoint[];
  walkForwardFolds: WalkForwardFoldResult[];
  heatmapAxis1Label: string;
  heatmapAxis2Label: string;
  heatmapCells: ParameterHeatmapCell[];
  /** Side-by-side summary table across all 6 rule defaults on this asset + OOS */
  allRulesComparison: Array<{
    ruleId: StrategyRuleId;
    name: string;
    oosCagrPct: number;
    oosSharpe: number;
    oosMaxDrawdownPct: number;
    timeInMarketPct: number;
    tradeCount: number;
  }>;
}
