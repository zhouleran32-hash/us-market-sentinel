export type EarlyWarningStatus = "not_seen" | "partly_seen" | "confirmed";

export interface EarlyWarningSignal {
  id: string;
  label: string;
  status: EarlyWarningStatus;
  currentValueLabel: string;
  thresholdLabel: string;
  triggerShort?: string;
  plainMeaning?: string;
  progressPct?: number;
  seriesId: string;
}

export interface NearTermScenarioAudit {
  thresholdLabel: string;
  core3mPct: number;
  analog3mPct: number;
  blendedBeforeNewsPct: number;
  newsTiltLogit: number;
  reconciledThresholdPct: number;
  formulaText: string;
}

export interface NearTermScenarioItem {
  id: "A" | "B" | "C" | "D" | "E";
  code: string;
  name: string;
  shortLabel: string;
  drawdownBucketLabel: string;
  horizonLabel: "1-3 months";
  probabilityPct: number;
  uncertaintyRangePct: [number, number];
  spxReturnRangePct: [number, number];
  spxPriceRange: [number, number];
  qqqReturnRangePct: [number, number];
  qqqPriceRange: [number, number];
  triggerDescription: string;
  unfoldingSigns: string[];
  signals: EarlyWarningSignal[];
  matchingEpisodes: string[];
  formulaAudit: NearTermScenarioAudit;
  tone: "emerald" | "sky" | "amber" | "orange" | "rose";
}

export interface NearTermThresholdSummary {
  p10Pct: number;
  p20Pct: number;
  p30Pct: number;
  reconciledSumCDE: number;
  reconciledSumDE: number;
  reconciledE: number;
  core10Pct: number;
  core20Pct: number;
  core30Pct: number;
  analog10Pct: number;
  analog20Pct: number;
  analog30Pct: number;
  newsTiltLogit: number;
  independentEpisodes: number;
  analogCount: number;
}

export interface NearTermScenarioReport {
  asOfDate: string;
  currentSpx: number | null;
  currentQqq: number | null;
  qqqDownsideBeta: number;
  qqqBetaSampleDays: number;
  qqqBetaUsedFallback: boolean;
  thresholds: NearTermThresholdSummary;
  scenarios: NearTermScenarioItem[];
  methodologySummary: string;
}

export interface MediumTermDriverMatch {
  id: string;
  label: string;
  weight: number;
  matchScore: number; // 0 to 1
  status: EarlyWarningStatus;
  currentReading: string;
  triggerRule: string;
  seriesId: string;
}

export interface MediumTermScenarioItem {
  id:
    | "soft_landing"
    | "rate_shock"
    | "sector_credit_unwind"
    | "stagflation_grind"
    | "policy_pivot_rally";
  name: string;
  historicalArchetype: string;
  horizonLabel: "6-12 months";
  probabilityPct: number;
  uncertaintyRangePct: [number, number];
  rawDriverScore: number;
  spxReturnRangePct: [number, number];
  qqqReturnRangePct: [number, number];
  maxDrawdownRangePct: [number, number];
  triggerDescription: string;
  unfoldingSigns: string[];
  higherLowerTriggers: {
    pushHigher: string;
    pushLower: string;
  };
  drivers: MediumTermDriverMatch[];
  tone: "emerald" | "amber" | "orange" | "rose" | "sky";
}

export interface MediumTermWeightMap {
  soft_landing: Record<string, number>;
  rate_shock: Record<string, number>;
  sector_credit_unwind: Record<string, number>;
  stagflation_grind: Record<string, number>;
  policy_pivot_rally: Record<string, number>;
}

export interface MediumTermScenarioReport {
  asOfDate: string;
  softmaxTemperature: number;
  core12m20PctProb: number;
  scenarios: MediumTermScenarioItem[];
  weights: MediumTermWeightMap;
}

export interface CapeDecileReturnRow {
  decile: number;
  label: string;
  capeMin: number;
  capeMax: number;
  sampleMonths5y: number;
  sampleMonths10y: number;
  real5yMedianPct: number | null;
  real5yP10Pct: number | null;
  real5yP90Pct: number | null;
  real5yPctNegative: number | null;
  real10yMedianPct: number | null;
  real10yP10Pct: number | null;
  real10yP90Pct: number | null;
  real10yPctNegative: number | null;
  isCurrentDecile: boolean;
}

export interface RealYieldInflationCell {
  realYieldBucket: string;
  inflationBucket: string;
  sampleMonths: number;
  real5yMedianPct: number | null;
  real10yMedianPct: number | null;
  real10yP10Pct: number | null;
  real10yP90Pct: number | null;
  isCurrentRegime: boolean;
}

export interface StructuralScenarioItem {
  id: string;
  title: string;
  historicalSpanLabel: string;
  startYear: number;
  endYear: number;
  description: string;
  isDescriptionEdited: boolean;
  sampleWindows5y: number;
  sampleWindows10y: number;
  real5yMedianPct: number | null;
  real5yP10Pct: number | null;
  real5yP90Pct: number | null;
  real10yMedianPct: number | null;
  real10yP10Pct: number | null;
  real10yP90Pct: number | null;
  spanTotalRealCagrPct: number | null;
  spanWorstRealDrawdownPct: number | null;
}

export interface FarFutureReport {
  asOfDate: string;
  dataBasisLabel: string;
  disclosure: string;
  currentCape: number | null;
  currentCapeDecile: number | null;
  currentRealYieldPct: number | null;
  currentInflationYoyPct: number | null;
  currentRegimeLabel: string;
  capeDeciles: CapeDecileReturnRow[];
  regimeMatrix: RealYieldInflationCell[];
  structuralScenarios: StructuralScenarioItem[];
}

export interface FanStepPoint {
  stepTd: number;
  horizonLabel: string;
  spxP5: number;
  spxP25: number;
  spxP50: number;
  spxP75: number;
  spxP95: number;
  qqqP5: number;
  qqqP25: number;
  qqqP50: number;
  qqqP75: number;
  qqqP95: number;
}

export interface MonteCarloTouchRow {
  horizonLabel: "1M" | "3M" | "6M" | "12M";
  horizonTd: number;
  mcTouch10Pct: number;
  mcTouch20Pct: number;
  mcTouch30Pct: number;
  analogTouch10Pct: number | null;
  analogTouch20Pct: number | null;
  analogTouch30Pct: number | null;
}

export interface KeyLevelRow {
  symbol: "SPX" | "QQQ";
  label: string;
  levelPrice: number;
  distancePct: number;
  mcTouch3mPct: number | null;
  mcTouch12mPct: number | null;
  basisNote: string;
}

export interface FanAndMonteCarloReport {
  asOfDate: string;
  currentSpx: number;
  currentQqq: number;
  qqqDownsideBeta: number;
  qqqBetaSampleDays: number;
  qqqBetaUsedFallback: boolean;
  analogCount: number;
  mcPaths: number;
  mcSeed: number;
  calmAnnVolPct: number;
  stressedAnnVolPct: number;
  initialStressedWeightPct: number;
  analogFan: FanStepPoint[];
  monteCarloFan: FanStepPoint[];
  touchProbabilities: MonteCarloTouchRow[];
  materialDisagreement: {
    hasDisagreement: boolean;
    severity: "none" | "moderate" | "material";
    headline: string;
    reasons: string[];
  };
  keyLevels: KeyLevelRow[];
}

export interface StressShockInput {
  hyOasDeltaBps: number;
  vixDeltaPts: number;
  yield10yDeltaBps: number;
  oilDeltaPct: number;
  unrateDeltaPp: number;
  capeShockPct: number;
}

export interface StressLabResult {
  shocks: StressShockInput;
  baseline: {
    compositeScore: number;
    bandLabel: string;
    coreScore: number;
    nearTerm: Array<{ id: string; name: string; probabilityPct: number }>;
    mediumTerm: Array<{ id: string; name: string; probabilityPct: number }>;
  };
  stressed: {
    compositeScore: number;
    bandLabel: string;
    coreScore: number;
    nearTerm: Array<{ id: string; name: string; probabilityPct: number }>;
    mediumTerm: Array<{ id: string; name: string; probabilityPct: number }>;
    topCategoryMovers: Array<{
      category: string;
      baselineScore: number;
      stressedScore: number;
      delta: number;
    }>;
  };
  reverseStress?: {
    achievedScore: number;
    targetScore: number;
    reachedTarget: boolean;
    iterations: number;
    recommendedShocks: StressShockInput;
    summary: string;
  };
}

export interface ScenarioHistoryPoint {
  asOfDate: string;
  compositeScore: number;
  nearGrindHigher: number;
  nearChoppyRange: number;
  nearHealthyCorrection: number;
  nearBearLeg: number;
  nearCrash: number;
  mediumProbabilities: Record<string, number>;
}

export interface Phase4ScenariosBundle {
  asOfDate: string;
  computedAtUtc: string;
  compositeScore: number;
  bandLabel: string;
  nearTerm: NearTermScenarioReport;
  mediumTerm: MediumTermScenarioReport;
  farFuture: FarFutureReport;
  fanAndMc: FanAndMonteCarloReport;
}
