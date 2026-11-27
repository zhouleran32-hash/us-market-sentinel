import { formatPercent, formatScore, formatScorePoints } from "@/lib/format";

export function summarizeDashboardPage(params: {
  compositeScore: number;
  bandLabel: string;
  topPillarLabel?: string;
  prob10in3m?: number;
  dominantScenarioLabel?: string;
  dominantScenarioPct?: number;
}): string {
  const top = params.topPillarLabel ?? "Volatility and Market Structure";
  const p10 =
    params.prob10in3m !== undefined ? formatPercent(params.prob10in3m, { decimals: 1 }) : "N/A";
  const dom =
    params.dominantScenarioLabel && params.dominantScenarioPct !== undefined
      ? ` while the most likely 1 to 3 month path is ${params.dominantScenarioLabel} at ${formatPercent(params.dominantScenarioPct, { decimals: 1 })}`
      : "";
  return `Overall market risk is ${params.bandLabel} at ${formatScore(params.compositeScore)} out of 10 led by ${top}, giving a ${p10} chance of a 10% drop in 3 months${dom}.`;
}

export function summarizeRiskPage(params: {
  compositeScore: number;
  quantScore: number;
  newsOverlay: number;
  topPillarLabel: string;
  topPillarScore: number | null;
}): string {
  const overlayText =
    Math.abs(params.newsOverlay) >= 0.005
      ? `, plus a ${formatScorePoints(params.newsOverlay, { signed: true })} news adjustment`
      : " with zero news adjustment";
  return `Rules-based risk sits at ${formatScore(params.quantScore)} out of 10${overlayText} to reach ${formatScore(params.compositeScore)}, with ${params.topPillarLabel} highest at ${formatScore(params.topPillarScore)}.`;
}

export function summarizeIndicatorsPage(params: {
  total: number;
  fresh: number;
  stale: number;
  highestRiskLabel?: string;
}): string {
  const lead = params.highestRiskLabel
    ? ` with ${params.highestRiskLabel} carrying the highest stress reading`
    : "";
  return `${params.fresh} of ${params.total} tracked indicators are fresh (${params.stale} stale or waiting)${lead}.`;
}

export function summarizeScenariosPage(params: {
  sumCDE: number;
  dominantLabel: string;
  dominantPct: number;
  confirmedWarnings: number;
}): string {
  return `Near-term scenario odds favor ${params.dominantLabel} at ${formatPercent(params.dominantPct, { decimals: 1 })}, with a ${formatPercent(params.sumCDE, { decimals: 1 })} chance of a 10% or larger drop and ${params.confirmedWarnings} confirmed early-warning lights.`;
}

export function summarizeHistoryPage(params: {
  episodeCount: number;
  topMatchDate?: string;
  topMatchSimilarityPct?: number;
  medianMaxDd6m?: number;
}): string {
  if (!params.topMatchDate) {
    return `Tracking ${params.episodeCount} historical crash episodes of 15% or more since 1871 to contextualize today’s market conditions.`;
  }
  return `Across ${params.episodeCount} major crash episodes, current conditions look closest to ${params.topMatchDate} (${formatPercent(params.topMatchSimilarityPct ?? 0, { decimals: 1 })} similarity), where similar setups saw a ${formatPercent(params.medianMaxDd6m ?? 0, { decimals: 1 })} median 6-month drawdown.`;
}

export function summarizeNewsPage(params: {
  overlayPts: number;
  storiesCount: number;
  escalatedCount: number;
}): string {
  const esc =
    params.escalatedCount > 0
      ? ` and ${params.escalatedCount} elevated theme${params.escalatedCount === 1 ? "" : "s"} active`
      : " with no narrative escalations active";
  return `From ${params.storiesCount} analyzed stories, the news overlay adds ${formatScorePoints(params.overlayPts, { signed: true })} to composite risk${esc}.`;
}

export function summarizeMethodologyPage(params: {
  coreScore: number;
  rocAuc: number | null;
  medianLeadDays: number | null;
}): string {
  const lead =
    params.medianLeadDays !== null ? `${Math.round(params.medianLeadDays)} days` : "unavailable";
  const rocLabel = params.rocAuc !== null ? params.rocAuc.toFixed(3) : "unavailable";
  return `The 1990+ Core model (currently ${formatScore(params.coreScore)} out of 10) achieves a walk-forward ROC AUC of ${rocLabel} for 15% drawdowns within 6 months, with a typical lead time of ${lead}.`;
}

export function summarizeOpportunitiesPage(params: {
  regimeLabel: string;
  compositeScore: number;
  stockCount: number;
  defensiveOnly: boolean;
}): string {
  if (params.defensiveOnly) {
    return `With composite risk high at ${formatScore(params.compositeScore)}, new aggressive stock longs are paused in favor of capital preservation, cash, and defined-risk hedges.`;
  }
  return `In the ${params.regimeLabel} regime (score ${formatScore(params.compositeScore)} out of 10), ${params.stockCount} screened equities and defined-risk options structures pass current safety filters.`;
}

export function summarizePortfolioPage(params: {
  holdingsCount: number;
  totalValueUsd: number;
  beta: number;
  stress20LossUsd: number;
}): string {
  if (params.holdingsCount === 0) {
    return "No local holdings are entered yet; add positions below to calculate portfolio beta, crash drawdowns, and defined-risk hedges privately.";
  }
  return `Across ${params.holdingsCount} local positions worth $${Math.round(params.totalValueUsd).toLocaleString("en-US")} (beta ${params.beta.toFixed(2)}), an S&P 500 20% drop estimates a $${Math.round(Math.abs(params.stress20LossUsd)).toLocaleString("en-US")} decline.`;
}

export function summarizeCalendarPage(params: {
  upcomingCount: number;
  nextHighEventTitle?: string;
  nextHighEventDate?: string;
}): string {
  if (params.nextHighEventTitle && params.nextHighEventDate) {
    return `${params.upcomingCount} upcoming events are scheduled, starting with ${params.nextHighEventTitle} on ${params.nextHighEventDate}.`;
  }
  return `${params.upcomingCount} upcoming macro releases, earnings dates, and custom reminders are tracked in Hong Kong Time.`;
}

export function summarizeAlertsPage(params: {
  enabledRules: number;
  firedCount: number;
  quietHoursEnabled: boolean;
}): string {
  const quiet = params.quietHoursEnabled
    ? "with HKT overnight quiet hours active"
    : "with overnight alerts unmuted";
  return `${params.enabledRules} automated risk alert rules are active ${quiet}, with ${params.firedCount} recorded triggers in the delivery log.`;
}

export function summarizePredictionLogPage(params: {
  totalSnapshots: number;
  resolved3mCount: number;
  brier3m10: number | null;
}): string {
  if (params.resolved3mCount === 0 || params.brier3m10 === null) {
    return `${params.totalSnapshots} daily forecast snapshots are logged and awaiting upcoming 1-month to 12-month horizon dates to resolve outcomes.`;
  }
  return `${params.totalSnapshots} daily snapshots are recorded; across ${params.resolved3mCount} resolved 3-month calls, the 10% drop model Brier score is ${params.brier3m10.toFixed(3)}.`;
}

export function summarizeSettingsPage(params: {
  totalWeight: number;
  riskCapitalUsd: number;
  optionsLevel: number;
}): string {
  return `Nine pillar weights currently sum to ${params.totalWeight}/100, risk capital is set to $${Math.round(params.riskCapitalUsd).toLocaleString("en-US")}, and options permission is at Level ${params.optionsLevel}.`;
}

export function summarizeHealthPage(params: {
  healthyCount: number;
  totalProviders: number;
  staleOrFailedCount: number;
  sanityFailedCount: number;
}): string {
  if (params.sanityFailedCount > 0 || params.staleOrFailedCount > 0) {
    return `${params.healthyCount} of ${params.totalProviders} feeds are up to date (${params.staleOrFailedCount} stale or failing), and ${params.sanityFailedCount} probability sanity checks need review.`;
  }
  return `All ${params.totalProviders} market data providers are fresh and all mathematical sanity rules pass cleanly.`;
}

export function summarizeAuditPage(params: {
  okCount: number;
  warnCount: number;
  failCount: number;
  capeAgeMonths: number;
}): string {
  const warnWord = params.warnCount === 1 ? "warning" : "warnings";
  if (params.failCount > 0) {
    return `${params.failCount} independent source cross-check failed (${params.warnCount} ${warnWord}, ${params.okCount} matched); Shiller official baseline age is ${params.capeAgeMonths} months.`;
  }
  return `${params.okCount} independent source cross-checks agree within tolerance (${params.warnCount} minor ${warnWord}) and Shiller official baseline age is ${params.capeAgeMonths} months.`;
}

export function summarizeQuantLabPage(
  consensus: {
    totalModels: number;
    evaluatedCount: number;
    stressCount: number;
    watchCount: number;
    strongEvidenceCount: number;
  },
  serviceOnline: boolean
): string {
  if (consensus.evaluatedCount === 0) {
    return serviceOnline
      ? "Python quantitative service is online and ready to compute the 10 experimental econometric and physics models on demand."
      : "No cached quantitative model fits yet, and the optional Python quant service is currently offline.";
  }
  const statusState = serviceOnline ? "service online" : "showing cached fits (service offline)";
  return `${consensus.stressCount} of ${consensus.totalModels} experimental models signal Stress (${consensus.watchCount} Watch) with ${consensus.strongEvidenceCount} showing Strong out-of-sample evidence (${statusState}).`;
}

export function summarizeThreeDLabPage(params: {
  sceneCount: number;
  activeSceneTitle: string;
  activeSourceTag: string;
}): string {
  return `Exploring ${params.sceneCount} interactive 3D market geometries built strictly from observed historical and options data, currently inspecting ${params.activeSceneTitle} (${params.activeSourceTag}).`;
}

export function summarizeStrategyLabPage(params: {
  asset: string;
  ruleName: string;
  oosCagrPct: number;
  buyHoldOosCagrPct: number;
  oosMaxDrawdownPct: number;
  combinationsTestedCount: number;
}): string {
  const diff = params.oosCagrPct - params.buyHoldOosCagrPct;
  const cmp =
    Math.abs(diff) < 0.05
      ? "matched Buy and Hold"
      : diff > 0
        ? `outperformed Buy and Hold by +${diff.toFixed(1)}% annually`
        : `trailed Buy and Hold by ${Math.abs(diff).toFixed(1)}% annually`;
  return `Out of sample on ${params.asset}, "${params.ruleName}" ${cmp} (${params.oosMaxDrawdownPct.toFixed(1)}% maximum drawdown) after costs across ${params.combinationsTestedCount} tested parameter combinations.`;
}
