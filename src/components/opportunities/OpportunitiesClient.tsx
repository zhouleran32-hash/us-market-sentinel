"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Calculator,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { PayoffLabPanel, type PayoffLabPreset } from "@/components/opportunities/PayoffLabPanel";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatAsOf,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRatio,
  formatScore,
} from "@/lib/format";
import type { OpportunitiesDashboardPayload } from "@/lib/opportunities/store";
import type { OptionIdeaCard } from "@/lib/options/templates";
import { summarizeOpportunitiesPage } from "@/lib/summary/page-summaries";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

type OpportunitiesTab = "screener" | "options" | "defensive" | "payoff";

interface OpportunitiesClientProps {
  initialPayload: OpportunitiesDashboardPayload;
  timezone: DisplayTimezone;
}

function fmtSignedDollars(v: number | null): string {
  if (v === null) return "Unlimited";
  return formatCurrency(v, { decimals: 0, signed: true });
}

function regimeTitle(regime: string): string {
  if (regime === "defensive") return "Defensive";
  if (regime === "balanced") return "Balanced";
  return "Risk-on";
}

function FactorMiniBar({ label, score }: { label: string; score: number }) {
  const tone =
    score >= 70
      ? "bg-emerald-600 dark:bg-emerald-500"
      : score >= 50
        ? "bg-sky-600 dark:bg-sky-500"
        : "bg-amber-600 dark:bg-amber-500";
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold tabular-nums">
          {formatNumber(score, { decimals: 0 })} / 100
        </span>
      </div>
      <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
        <div
          className={`h-full ${tone}`}
          style={{ width: `${Math.min(100, Math.max(4, score))}%` }}
        />
      </div>
    </div>
  );
}

export function OpportunitiesClient({ initialPayload, timezone }: OpportunitiesClientProps) {
  const [payload, setPayload] = React.useState(initialPayload);
  const [activeTab, setActiveTab] = React.useState<OpportunitiesTab>("screener");
  const [loadingSim, setLoadingSim] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [labPreset, setLabPreset] = React.useState<PayoffLabPreset | null>(null);

  async function applySimulatedRisk(override: number | null) {
    setLoadingSim(true);
    setErrorMsg(null);
    try {
      const qs = override !== null ? `?riskOverride=${override.toFixed(1)}` : "";
      const res = await fetch(`/api/opportunities${qs}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as OpportunitiesDashboardPayload;
      setPayload(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run regime simulation");
    } finally {
      setLoadingSim(false);
    }
  }

  async function refreshUniverseLive() {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          riskOverride: payload.simulatedRiskOverride,
          allowLlmThesis: false,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as OpportunitiesDashboardPayload;
      setPayload(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Refresh request failed");
    } finally {
      setRefreshing(false);
    }
  }

  function openIdeaInPayoffLab(idea: OptionIdeaCard) {
    setLabPreset({
      label: `${idea.symbol} ${idea.strategyType}`,
      symbol: idea.symbol,
      spotPrice: idea.spotPrice,
      underlyingShares: idea.underlyingSharesIncluded,
      legs: idea.legs,
    });
    setActiveTab("payoff");
  }

  const regimeBadgeVariant =
    payload.screener.regime === "defensive"
      ? "danger"
      : payload.screener.regime === "balanced"
        ? "info"
        : "success";

  const pageSummary = summarizeOpportunitiesPage({
    regimeLabel: regimeTitle(payload.screener.regime),
    compositeScore: payload.effectiveCompositeRiskScore,
    stockCount: payload.screener.topOpportunities.length,
    defensiveOnly: payload.screener.topOpportunities.length === 0,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Opportunities & Defined-Risk Options"
        subtitle="7-factor equity screener, fragility alerts, defined-risk options (never naked shorts or same-day expiry), defensive exchange-traded funds, and offline Black-Scholes Payoff Lab."
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant={regimeBadgeVariant}>
              Regime: {regimeTitle(payload.screener.regime)} (
              {formatScore(payload.effectiveCompositeRiskScore)} out of 10)
            </Badge>
            <Badge variant="outline">
              Options permission Level {payload.effectiveOptionsPermissionLevel}
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              Data as of {formatDisplayTime(payload.fetchedAtUtc, timezone)}
            </Badge>
          </>
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={refreshUniverseLive}
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Refreshing..." : "Refresh fundamentals & chains"}</span>
          </Button>
        }
      />

      <p className="text-muted-foreground text-sm">
        {payload.fundamentalsCount} cached securities · 3-month Treasury bill{" "}
        {payload.treasury3mYieldPct !== null
          ? formatPercent(payload.treasury3mYieldPct, { decimals: 2 })
          : "Unavailable"}{" "}
        · Risk capital{" "}
        <strong className="text-foreground tabular-nums">
          {formatCurrency(payload.profile.riskCapitalUsd, { decimals: 0 })}
        </strong>{" "}
        (maximum {formatPercent(payload.profile.maxLossPerTradePct, { decimals: 1 })} risk per
        trade).{" "}
        <Link href="/settings" className="text-foreground underline underline-offset-4">
          Edit risk profile
        </Link>
      </p>

      {/* Simulation & Breadth Strip */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Regime simulation:</span>
            <Button
              type="button"
              size="sm"
              variant={payload.simulatedRiskOverride === null ? "default" : "outline"}
              disabled={loadingSim}
              onClick={() => applySimulatedRisk(null)}
            >
              Live ({formatScore(payload.liveCompositeRiskScore, { decimals: 1 })})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={payload.simulatedRiskOverride === 3.2 ? "default" : "outline"}
              disabled={loadingSim}
              onClick={() => applySimulatedRisk(3.2)}
            >
              Calm (3.2)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={payload.simulatedRiskOverride === 5.8 ? "default" : "outline"}
              disabled={loadingSim}
              onClick={() => applySimulatedRisk(5.8)}
            >
              Balanced (5.8)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                payload.simulatedRiskOverride !== null && payload.simulatedRiskOverride >= 7.5
                  ? "destructive"
                  : "outline"
              }
              data-testid="simulate-high-risk-btn"
              disabled={loadingSim}
              onClick={() => applySimulatedRisk(8.2)}
            >
              High / Severe (8.2)
            </Button>
          </div>

          <div className="text-muted-foreground flex flex-wrap items-center gap-4 text-sm">
            <span>
              Universe breadth ({payload.breadth.sampleSize} stocks):{" "}
              <strong className="text-foreground tabular-nums">
                {payload.breadth.pctAbove200Dma !== null
                  ? `${formatPercent(payload.breadth.pctAbove200Dma, { decimals: 0 })} above 200-day average`
                  : "Unavailable"}
              </strong>
            </span>
            <span>
              52-week highs / lows:{" "}
              <strong className="text-foreground tabular-nums">
                {payload.breadth.near52wHighCount} / {payload.breadth.near52wLowCount}
              </strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {errorMsg ? (
        <div className="rounded-lg border border-red-600/40 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {payload.screener.defensiveBanner ? (
        <div
          data-testid="defensive-regime-banner"
          className="flex flex-wrap items-start gap-3 rounded-xl border border-red-600/40 bg-red-500/10 p-4 text-sm text-red-900 dark:text-red-200"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">{payload.screener.defensiveBanner}</div>
            {payload.screener.noGoodOpportunitiesMessage ? (
              <div className="text-sm leading-relaxed">
                {payload.screener.noGoodOpportunitiesMessage}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button
          type="button"
          size="sm"
          variant={activeTab === "screener" ? "default" : "outline"}
          onClick={() => setActiveTab("screener")}
        >
          <TrendingUp className="h-4 w-4" aria-hidden="true" />
          <span>Stock screener ({payload.screener.topOpportunities.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "options" ? "default" : "outline"}
          onClick={() => setActiveTab("options")}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Defined-risk options ({payload.optionIdeas.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "defensive" ? "default" : "outline"}
          onClick={() => setActiveTab("defensive")}
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span>Defensive &amp; hedges ({payload.screener.defensiveIdeas.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "payoff" ? "default" : "outline"}
          onClick={() => setActiveTab("payoff")}
          data-testid="tab-payoff-lab"
        >
          <Calculator className="h-4 w-4" aria-hidden="true" />
          <span>Offline payoff lab</span>
        </Button>
      </div>

      {/* TAB 1: STOCK SCREENER */}
      {activeTab === "screener" ? (
        <div className="space-y-6">
          <div className="bg-muted/30 rounded-lg border px-4 py-3 text-sm">
            <span className="font-semibold">Factor weights applied: </span>
            <span className="text-muted-foreground">{payload.screener.weightSummary}</span>
          </div>

          {payload.screener.topOpportunities.length === 0 ? (
            <Card data-testid="no-good-opportunities-card">
              <CardHeader>
                <CardTitle className="text-lg">
                  No good long equity opportunities right now
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  {payload.screener.noGoodOpportunitiesMessage ??
                    "Defensive regime active — review Defensive exchange-traded funds, Treasury cash, or Defined-Risk Hedges."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => setActiveTab("defensive")}>
                  View defensive &amp; hedges
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab("options")}
                >
                  View defined-risk hedge options
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              {payload.screener.topOpportunities.map((card) => (
                <Card
                  key={card.ticker}
                  data-testid={`opportunity-card-${card.ticker}`}
                  className="min-w-0 overflow-hidden"
                >
                  <CardHeader className="pb-3">
                    <CardTitle className="flex flex-wrap items-baseline gap-2 text-lg leading-snug">
                      <span className="font-mono font-bold">{card.ticker}</span>
                      <span className="text-muted-foreground text-sm font-normal">{card.name}</span>
                    </CardTitle>
                    <CardDescription className="mt-1 text-sm tabular-nums">
                      {card.sector} · Price{" "}
                      <strong className="text-foreground">
                        {formatCurrency(card.price, { decimals: 2 })}
                      </strong>{" "}
                      · Beta{" "}
                      {card.keyMetrics.beta !== null
                        ? formatRatio(card.keyMetrics.beta, { decimals: 2 })
                        : "Unavailable"}{" "}
                      · Forward P/E{" "}
                      {card.keyMetrics.forwardPe !== null
                        ? formatRatio(card.keyMetrics.forwardPe)
                        : "Unavailable"}
                    </CardDescription>
                    <div className="mt-2">
                      <Badge variant="success" className="tabular-nums">
                        Factor score {formatNumber(card.compositeFactorScore, { decimals: 1 })} out
                        of 100
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 text-sm">
                    {card.fragilityFlags.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {card.fragilityFlags.map((flag) => (
                          <Badge
                            key={flag.code}
                            variant={flag.severity === "high" ? "danger" : "warning"}
                            className="max-w-full text-left leading-snug whitespace-normal!"
                          >
                            {flag.label}
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    {/* Clean 2-column grid so dollar ranges never wrap awkwardly */}
                    <div className="bg-muted/25 grid grid-cols-1 gap-3 rounded-lg border p-3.5 tabular-nums sm:grid-cols-2">
                      <div>
                        <div className="text-muted-foreground text-xs">Entry zone</div>
                        <div className="mt-0.5 font-semibold whitespace-nowrap">
                          {formatCurrency(card.entryZoneLow, { decimals: 2 })} to{" "}
                          {formatCurrency(card.entryZoneHigh, { decimals: 2 })}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-xs">Invalidation stop</div>
                        <div className="mt-0.5 font-semibold text-red-700 dark:text-red-300">
                          {formatCurrency(card.invalidationLevel, { decimals: 2 })}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-xs">
                          Target &amp; reward/risk
                        </div>
                        <div className="mt-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                          {formatCurrency(card.targetLevel, { decimals: 2 })} (
                          {formatRatio(card.rewardRiskRatio)})
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-xs">
                          Suggested position (ATR-sized)
                        </div>
                        <div className="mt-0.5 font-semibold">
                          {formatCurrency(card.suggestedPositionUsd, { decimals: 0 })} (
                          {card.suggestedShares} shares)
                        </div>
                      </div>
                    </div>

                    <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                      {card.thesisText}
                    </p>

                    <DetailsToggle label="Seven-factor breakdown (0 to 100 scale)">
                      <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
                        <FactorMiniBar label="Quality" score={card.factors.quality} />
                        <FactorMiniBar label="Value" score={card.factors.value} />
                        <FactorMiniBar label="Growth" score={card.factors.growth} />
                        <FactorMiniBar label="Trend" score={card.factors.trend} />
                        <FactorMiniBar label="Safety" score={card.factors.safety} />
                        <FactorMiniBar label="Pullback" score={card.factors.pullback} />
                        <FactorMiniBar label="Catalyst" score={card.factors.catalyst} />
                      </div>
                    </DetailsToggle>

                    <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">
                      <span>
                        {card.nextEarningsDate
                          ? `Next earnings: ${formatAsOf(card.nextEarningsDate)}${
                              card.daysToEarnings !== null ? ` (${card.daysToEarnings} days)` : ""
                            }`
                          : "No imminent earnings date reported"}
                      </span>
                      <a
                        href={card.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline underline-offset-4"
                      >
                        <span>
                          {card.sourceName} ({formatAsOf(card.asOfDate)})
                        </span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {payload.screener.crowdedOrFragile.length > 0 ? (
            <Card className="min-w-0 overflow-hidden">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <AlertTriangle
                    className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                    aria-hidden="true"
                  />
                  <span>Crowded or Fragile Watchlist</span>
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  Stocks flagged for stretched valuations, extreme 12-month gains, imminent
                  earnings, high stress beta, or crowded narratives.
                </CardDescription>
              </CardHeader>
              <CardContent className="min-w-0 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="text-muted-foreground border-b text-xs">
                      <th className="py-2 pr-3 font-medium">Ticker</th>
                      <th className="py-2 pr-3 text-right font-medium">Price</th>
                      <th className="py-2 pr-3 text-right font-medium">12-month return</th>
                      <th className="py-2 pr-3 text-right font-medium">Forward P/E</th>
                      <th className="py-2 pr-3 text-right font-medium">Beta</th>
                      <th className="py-2 font-medium">Fragility warnings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {payload.screener.crowdedOrFragile.map((row) => (
                      <tr key={row.ticker}>
                        <td className="py-2.5 pr-3 font-mono font-semibold">{row.ticker}</td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatCurrency(row.price, { decimals: 2 })}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {row.keyMetrics.ret12mPct !== null
                            ? formatPercent(row.keyMetrics.ret12mPct, { decimals: 1, signed: true })
                            : "Unavailable"}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {row.keyMetrics.forwardPe !== null
                            ? formatRatio(row.keyMetrics.forwardPe)
                            : "Unavailable"}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {row.keyMetrics.beta !== null
                            ? formatRatio(row.keyMetrics.beta, { decimals: 2 })
                            : "Unavailable"}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {row.fragilityFlags.map((f) => (
                              <Badge
                                key={f.code}
                                variant={f.severity === "high" ? "danger" : "warning"}
                              >
                                {f.label}
                              </Badge>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: DEFINED-RISK OPTIONS */}
      {activeTab === "options" ? (
        <div className="space-y-4">
          <div className="bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm">
            <span>
              <strong>Safety rules active:</strong> Defined-risk spreads only · Open interest ≥ 500
              · Bid-ask spread ≤ 8% · Days to expiry {payload.profile.optionsMinDte} to{" "}
              {payload.profile.optionsMaxDte} · No naked short options or same-day expirations.
            </span>
            <Link href="/settings" className="font-medium underline underline-offset-4">
              Permission Level {payload.effectiveOptionsPermissionLevel} (configure)
            </Link>
          </div>

          <div className="grid items-start gap-6 lg:grid-cols-2">
            {payload.optionIdeas.map((idea) => (
              <Card key={idea.id} data-testid={`option-idea-${idea.id}`} className="min-w-0">
                <CardHeader className="pb-3">
                  <CardTitle className="flex flex-wrap items-baseline gap-2 text-lg">
                    <span className="font-mono font-bold">{idea.symbol}</span>
                    <span>{idea.strategyType}</span>
                  </CardTitle>
                  <CardDescription className="mt-1 text-sm tabular-nums">
                    Spot {formatCurrency(idea.spotPrice, { decimals: 2 })} · Expires{" "}
                    {formatAsOf(idea.expirationDate)} ({idea.dte} days) · {idea.ivStatusLabel}
                  </CardDescription>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge variant={idea.stance === "defensive" ? "warning" : "info"}>
                      {idea.stance === "defensive"
                        ? "Defensive"
                        : idea.stance === "income_hedge"
                          ? "Income hedge"
                          : "Bullish"}
                    </Badge>
                    <Badge variant="outline">Level {idea.requiredLevel}</Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 text-sm">
                  <div className="space-y-1.5 tabular-nums">
                    {idea.legs.map((l) => (
                      <div
                        key={l.id}
                        className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 rounded border px-3 py-2 text-sm"
                      >
                        <span className="font-medium">
                          {l.side === "long" ? "Buy" : "Sell"} {l.contracts}×{" "}
                          {formatCurrency(l.strike, { decimals: 1 })}{" "}
                          {l.optionType === "call" ? "Call" : "Put"}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          at {formatCurrency(l.premium, { decimals: 2 })} · Implied volatility{" "}
                          {formatPercent(l.ivPct, { decimals: 1 })}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="bg-muted/20 grid grid-cols-1 gap-3 rounded-lg border p-3.5 tabular-nums sm:grid-cols-2">
                    <div>
                      <div className="text-muted-foreground text-xs">Maximum loss (capped)</div>
                      <div className="mt-0.5 font-bold text-red-700 dark:text-red-300">
                        {fmtSignedDollars(idea.maxLossUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Maximum gain</div>
                      <div className="mt-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                        {fmtSignedDollars(idea.maxGainUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Breakeven price(s)</div>
                      <div className="mt-0.5 font-semibold">
                        {idea.breakevens
                          .map((b) => formatCurrency(b, { decimals: 2 }))
                          .join(" / ") || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-xs">Probability of profit</div>
                      <div className="mt-0.5 font-semibold">
                        {formatPercent(idea.probabilityOfProfitPct, { decimals: 1 })}
                      </div>
                    </div>
                  </div>

                  <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                    {idea.whyFitsRegime}
                  </p>

                  <DetailsToggle label="Scenario payoffs and exit plan">
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-xs">
                        <span className="text-muted-foreground font-medium">
                          Expected payoff across scenarios:
                        </span>
                        <span className="font-semibold tabular-nums">
                          {idea.expectedScenarioPayoffUsd !== null
                            ? fmtSignedDollars(idea.expectedScenarioPayoffUsd)
                            : "Unavailable"}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {idea.scenarioPayoffs.map((s) => (
                          <div
                            key={s.scenarioId}
                            className="bg-muted/20 rounded border px-2 py-1.5 text-center text-xs tabular-nums"
                          >
                            <div className="text-muted-foreground">
                              {s.scenarioId} ({formatPercent(s.probability * 100, { decimals: 0 })})
                            </div>
                            <div
                              className={
                                s.pnlMidUsd >= 0
                                  ? "font-semibold text-emerald-700 dark:text-emerald-300"
                                  : "font-semibold text-red-700 dark:text-red-300"
                              }
                            >
                              {fmtSignedDollars(s.pnlMidUsd)}
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">
                        <strong className="text-foreground">Exit plan:</strong>{" "}
                        {idea.invalidationAndExit}
                      </p>
                    </div>
                  </DetailsToggle>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                    <span className="text-muted-foreground text-xs">
                      {idea.liquiditySummary} · {idea.sourceName} (Data as of{" "}
                      {formatDisplayTime(idea.fetchedAtUtc, timezone)})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openIdeaInPayoffLab(idea)}
                    >
                      Load in payoff lab
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {/* TAB 3: DEFENSIVE & HEDGES */}
      {activeTab === "defensive" ? (
        <div className="grid items-start gap-6 md:grid-cols-2 lg:grid-cols-3">
          {payload.screener.defensiveIdeas.map((item) => (
            <Card key={item.ticker} className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="font-mono text-lg font-bold">{item.ticker}</CardTitle>
                <CardDescription className="text-sm">{item.name}</CardDescription>
                <div className="mt-1.5">
                  <Badge variant="outline">{item.category.replace(/_/g, " ")}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground leading-relaxed">{item.role}</p>
                <div className="bg-muted/25 grid grid-cols-2 gap-3 rounded-lg border p-3 text-xs tabular-nums">
                  <div>
                    <span className="text-muted-foreground">Price: </span>
                    <strong className="text-foreground">
                      {item.price !== null
                        ? formatCurrency(item.price, { decimals: 2 })
                        : "Unavailable"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Beta: </span>
                    <strong className="text-foreground">
                      {item.beta !== null ? formatRatio(item.beta, { decimals: 2 }) : "Unavailable"}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">1-year drop: </span>
                    <strong className="text-foreground">
                      {item.maxDrawdown1yPct !== null
                        ? formatPercent(-Math.abs(item.maxDrawdown1yPct), {
                            decimals: 1,
                            signed: true,
                          })
                        : "Unavailable"}
                    </strong>
                  </div>
                  <div className="text-foreground font-medium">{item.yieldOrRetLabel}</div>
                </div>
                <div className="text-muted-foreground text-xs">
                  {item.sourceName}{" "}
                  {item.asOfDate ? `(Data as of ${formatAsOf(item.asOfDate)})` : ""}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {/* TAB 4: OFFLINE PAYOFF LAB */}
      {activeTab === "payoff" ? (
        <PayoffLabPanel
          key={labPreset?.label ?? "default-payoff-lab"}
          scenarios={payload.scenarios}
          riskFreeRatePct={payload.treasury3mYieldPct ?? 4.3}
          externalPreset={labPreset}
        />
      ) : null}

      <p className="text-muted-foreground border-t pt-4 text-center text-xs">
        <Activity className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
        Educational research tool only — not personalized financial advice. Every probability and
        scenario estimate depends on model inputs.
      </p>
    </div>
  );
}
