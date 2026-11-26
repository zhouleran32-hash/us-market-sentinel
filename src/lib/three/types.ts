export type SceneSourceTag = "MARKET" | "MODEL" | "MARKET + MODEL";

export type ThreeSceneId =
  | "crash-landscape"
  | "iv-surface"
  | "yield-curve"
  | "path-cloud"
  | "market-coupling"
  | "phase-space"
  | "option-surface";

export interface AxisSpec {
  label: string;
  unit: string;
  min: number;
  max: number;
  ticks?: Array<{ pos: number; label: string }>;
}

export interface ColorLegendSpec {
  lowLabel: string;
  midLabel: string;
  highLabel: string;
  maskedLabel?: string;
  palette: "risk" | "iv" | "yield" | "diverging" | "pnl" | "year";
}

export interface SurfaceCellPoint {
  ix: number;
  iy: number;
  x: number;
  y: number;
  z: number | null;
  obsCount: number;
  masked: boolean;
  label?: string;
}

export interface ThreeSceneBase {
  id: ThreeSceneId;
  order: number;
  title: string;
  whatYouSee: string;
  sourceTag: SceneSourceTag;
  asOfDate: string;
  screenReaderSummary: string;
  axes: {
    x: AxisSpec;
    y: AxisSpec;
    z: AxisSpec;
  };
  colorLegend: ColorLegendSpec;
  notes?: string[];
}

export type LandscapeAxisMode = "baa_vix" | "cape_vix" | "curve_baa";

export interface CrashTrajectoryPoint {
  date: string;
  x: number;
  y: number;
  z: number;
}

export interface CrashWarningDot {
  date: string;
  x: number;
  y: number;
  z: number;
  maxDropPct: number;
}

export interface Scene1CrashLandscapeData extends ThreeSceneBase {
  id: "crash-landscape";
  axisMode: LandscapeAxisMode;
  nx: number;
  ny: number;
  xValues: number[];
  yValues: number[];
  cells: SurfaceCellPoint[];
  trajectory60d: CrashTrajectoryPoint[];
  crashDots20pct: CrashWarningDot[];
  todayPoint: CrashTrajectoryPoint | null;
  unmaskedCount: number;
  maskedCount: number;
  minObsThreshold: number;
}

export interface IvMarketPoint {
  logMoneyness: number;
  dte: number;
  strike: number;
  ivPct: number;
  optionType: "call" | "put";
  openInterest: number;
}

export interface IvHistoryFrame {
  asOfDate: string;
  atmIvPct: number;
  spotPrice: number;
}

export interface Scene2IvSurfaceData extends ThreeSceneBase {
  id: "iv-surface";
  symbol: "SPY" | "QQQ";
  spotPrice: number;
  nx: number;
  ny: number;
  xValues: number[]; // log-moneyness ln(K/F)
  yValues: number[]; // DTE (days)
  cells: SurfaceCellPoint[];
  marketPoints: IvMarketPoint[];
  skew25DeltaPct: number | null;
  termSlopePct: number | null;
  skewSteepening: boolean;
  historyFrames: IvHistoryFrame[];
  isHestonFallback: boolean;
}

export interface YieldPcaFactor {
  name: "Level" | "Slope" | "Curvature";
  varianceExplainedPct: number;
  loadings: Array<{ tenorLabel: string; weight: number }>;
}

export interface Scene3YieldCurveData extends ThreeSceneBase {
  id: "yield-curve";
  tenors: Array<{ seriesId: string; label: string; years: number }>;
  dates: string[];
  nx: number;
  ny: number;
  cells: SurfaceCellPoint[];
  invertedDateIndices: number[];
  pcaFactors: YieldPcaFactor[];
  latestSpread10y2yPct: number | null;
}

export interface Scene4PathCloudData extends ThreeSceneBase {
  id: "path-cloud";
  pathSource: "montecarlo" | "analogs";
  days: number[];
  returnBinsPct: number[];
  nx: number;
  ny: number;
  cells: SurfaceCellPoint[];
  touchPlanesPct: number[]; // [-10, -20, -30]
  quantilePaths: Array<{ day: number; p10: number; p50: number; p90: number }>;
  scenarioBands: Array<{ label: string; color: string; minRet: number; maxRet: number }>;
}

export interface CouplingFrame {
  asOfDate: string;
  absorptionRatioPct: number;
  mpUpperBound: number;
  matrix: number[][]; // N x N Pearson correlation [-1, 1]
}

export interface Scene5CouplingBarsData extends ThreeSceneBase {
  id: "market-coupling";
  sectors: Array<{ ticker: string; label: string }>;
  frames: CouplingFrame[];
  eigenSpectrum: Array<{ rank: number; eigenvalue: number; mpUpper: number }>;
}

export interface PhaseSpacePoint {
  date: string;
  year: number;
  realizedVol20dPct: number;
  return20dPct: number;
  drawdownPct: number;
  isCrashEpisode: boolean;
  episodeLabel?: string;
}

export interface Scene6PhaseSpaceData extends ThreeSceneBase {
  id: "phase-space";
  points: PhaseSpacePoint[];
  analogGhostTrails: Array<{ label: string; points: PhaseSpacePoint[] }>;
}

export interface Scene7OptionSurfaceData extends ThreeSceneBase {
  id: "option-surface";
  strategyLabel: string;
  symbol: string;
  spotPrice: number;
  ivShiftPct: number;
  riskFreeRatePct: number;
  nx: number;
  ny: number;
  xValues: number[]; // underlying prices
  yValues: number[]; // DTEs descending toward 0
  cells: SurfaceCellPoint[];
  breakevenCurve: Array<{ dte: number; price: number }>;
}

export type AnyThreeSceneData =
  | Scene1CrashLandscapeData
  | Scene2IvSurfaceData
  | Scene3YieldCurveData
  | Scene4PathCloudData
  | Scene5CouplingBarsData
  | Scene6PhaseSpaceData
  | Scene7OptionSurfaceData;
