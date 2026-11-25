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
import { PayoffLabPanel, type PayoffLabPreset } from "@/components/opportunities/PayoffLabPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OpportunitiesDashboardPayload } from "@/lib/opportunities/store";
import type { OptionIdeaCard } from "@/lib/options/templates";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

type OpportunitiesTab = "screener" | "options" | "defensive" | "payoff";

interface OpportunitiesClientProps {
  initialPayload: OpportunitiesDashboardPayload;
  timezone: DisplayTimezone;
}

function fmtSignedDollars(v: number | null): string {
  if (v === null) return "Unlimited";
  const prefix = v >= 0 ? "+" : "-";
  return `${prefix}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function FactorMiniBar({ label, score }: { label: string; score: number }) {
  const tone = score >= 70 ? "bg-emerald-500" : score >= 50 ? "bg-sky-500" : "bg-amber-500";
  return (
    <div className="space-y-0.5 text-[11px]">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold">{score.toFixed(0)}</span>
      </div>
      <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">
              Opportunities & Defined-Risk Options
            </h1>
            <Badge variant={regimeBadgeVariant}>
              Regime: {payload.screener.regime.toUpperCase()} (
              {payload.effectiveCompositeRiskScore.toFixed(2)}/10)
            </Badge>
            <Badge variant="outline">
              Options Tier Level {payload.effectiveOptionsPermissionLevel}
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm">
            7-factor equity screener, fragility flags, defined-risk options (no naked short options
            or 0DTE), defensive ETFs, and offline Black-Scholes Payoff Lab.
          </p>
          <p className="text-muted-foreground text-xs">
            As of {formatDisplayTime(payload.fetchedAtUtc, timezone)} ({timezone}) ·{" "}
            {payload.fundamentalsCount} cached securities · 3M T-Bill{" "}
            {payload.treasury3mYieldPct !== null
              ? `${payload.treasury3mYieldPct.toFixed(2)}%`
              : "N/A"}{" "}
            · Risk Capital{" "}
            <span className="font-mono font-medium">
              ${payload.profile.riskCapitalUsd.toLocaleString("en-US")}
            </span>{" "}
            (max {payload.profile.maxLossPerTradePct}% risk/trade).{" "}
            <Link href="/settings" className="underline">
              Edit risk profile
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            <span>{refreshing ? "Refreshing..." : "Refresh Fundamentals & Chains"}</span>
          </Button>
        </div>
      </div>

      {/* Simulation & Breadth Strip */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold">Regime Simulation:</span>
            <Button
              type="button"
              size="sm"
              variant={payload.simulatedRiskOverride === null ? "default" : "outline"}
              disabled={loadingSim}
              onClick={() => applySimulatedRisk(null)}
            >
              Live ({payload.liveCompositeRiskScore.toFixed(1)})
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

          <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
            <span>
              Universe Breadth ({payload.breadth.sampleSize} eq):{" "}
              <strong className="text-foreground font-mono">
                {payload.breadth.pctAbove200Dma !== null
                  ? `${payload.breadth.pctAbove200Dma}% > 200-DMA`
                  : "N/A"}
              </strong>
            </span>
            <span>
              52W Highs/Lows:{" "}
              <strong className="text-foreground font-mono">
                {payload.breadth.near52wHighCount} / {payload.breadth.near52wLowCount}
              </strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {payload.screener.defensiveBanner ? (
        <div
          data-testid="defensive-regime-banner"
          className="flex flex-wrap items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">{payload.screener.defensiveBanner}</div>
            {payload.screener.noGoodOpportunitiesMessage ? (
              <div className="text-xs font-medium">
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
          <span>Stock Screener ({payload.screener.topOpportunities.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "options" ? "default" : "outline"}
          onClick={() => setActiveTab("options")}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Defined-Risk Options ({payload.optionIdeas.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "defensive" ? "default" : "outline"}
          onClick={() => setActiveTab("defensive")}
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span>Defensive & Hedges ({payload.screener.defensiveIdeas.length})</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "payoff" ? "default" : "outline"}
          onClick={() => setActiveTab("payoff")}
          data-testid="tab-payoff-lab"
        >
          <Calculator className="h-4 w-4" aria-hidden="true" />
          <span>Offline Payoff Lab</span>
        </Button>
      </div>

      {/* TAB 1: STOCK SCREENER */}
      {activeTab === "screener" ? (
        <div className="space-y-6">
          <div className="bg-muted/30 rounded-lg border px-4 py-2.5 text-xs">
            <span className="font-semibold">Factor Weights Applied: </span>
            <span className="text-muted-foreground">{payload.screener.weightSummary}</span>
          </div>

          {payload.screener.topOpportunities.length === 0 ? (
            <Card data-testid="no-good-opportunities-card">
              <CardHeader>
                <CardTitle className="text-base">
                  No good long equity opportunities right now
                </CardTitle>
                <CardDescription>
                  {payload.screener.noGoodOpportunitiesMessage ??
                    "Defensive regime active — review Defensive ETFs, Treasury cash, or Defined-Risk Hedges."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => setActiveTab("defensive")}>
                  View Defensive & Hedges
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab("options")}
                >
                  View Defined-Risk Hedge Options
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {payload.screener.topOpportunities.map((card) => (
                <Card
                  key={card.ticker}
                  data-testid={`opportunity-card-${card.ticker}`}
                  className="min-w-0 overflow-hidden"
                >
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                          <span className="font-mono">{card.ticker}</span>
                          <span className="text-muted-foreground text-sm font-normal">
                            {card.name}
                          </span>
                        </CardTitle>
                        <CardDescription className="text-xs">
                          {card.sector} · Spot{" "}
                          <span className="text-foreground font-mono font-semibold">
                            ${card.price.toFixed(2)}
                          </span>{" "}
                          · Beta {card.keyMetrics.beta?.toFixed(2) ?? "N/A"} · Fwd P/E{" "}
                          {card.keyMetrics.forwardPe !== null
                            ? `${card.keyMetrics.forwardPe.toFixed(1)}x`
                            : "N/A"}
                        </CardDescription>
                      </div>
                      <Badge variant="success" className="font-mono text-xs">
                        Score {card.compositeFactorScore.toFixed(1)}/100
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    {card.fragilityFlags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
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

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                      <FactorMiniBar label="Quality" score={card.factors.quality} />
                      <FactorMiniBar label="Value" score={card.factors.value} />
                      <FactorMiniBar label="Growth" score={card.factors.growth} />
                      <FactorMiniBar label="Trend" score={card.factors.trend} />
                      <FactorMiniBar label="Safety" score={card.factors.safety} />
                      <FactorMiniBar label="Pullback" score={card.factors.pullback} />
                      <FactorMiniBar label="Catalyst" score={card.factors.catalyst} />
                    </div>

                    <div className="bg-muted/25 grid gap-2 rounded-lg border p-2.5 sm:grid-cols-4">
                      <div>
                        <div className="text-muted-foreground text-[10px]">Entry Zone</div>
                        <div className="font-mono font-semibold">
                          ${card.entryZoneLow.toFixed(2)}–${card.entryZoneHigh.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-[10px]">Invalidation</div>
                        <div className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                          ${card.invalidationLevel.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-[10px]">Target / R:R</div>
                        <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          ${card.targetLevel.toFixed(2)} ({card.rewardRiskRatio.toFixed(1)}x)
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground text-[10px]">ATR Position Size</div>
                        <div className="font-mono font-semibold">
                          ${card.suggestedPositionUsd.toLocaleString("en-US")} (
                          {card.suggestedShares} sh)
                        </div>
                      </div>
                    </div>

                    <p className="text-muted-foreground leading-relaxed">{card.thesisText}</p>

                    <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]">
                      <span>
                        {card.nextEarningsDate
                          ? `Next earnings: ${card.nextEarningsDate}${
                              card.daysToEarnings !== null ? ` (${card.daysToEarnings}d)` : ""
                            }`
                          : "No imminent earnings date reported"}
                      </span>
                      <a
                        href={card.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline"
                      >
                        <span>
                          {card.sourceName} ({card.asOfDate})
                        </span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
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
                <CardTitle className="flex items-center gap-2 text-base">
                  <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <span>Crowded or Fragile Watchlist</span>
                </CardTitle>
                <CardDescription>
                  Securities flagged for stretched valuations, +100% 12-month parabolic runs,
                  imminent earnings, high stress beta, or crowded narrative risk.
                </CardDescription>
              </CardHeader>
              <CardContent className="min-w-0 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="text-muted-foreground border-b">
                      <th className="py-2 pr-3 font-medium">Ticker</th>
                      <th className="py-2 pr-3 font-medium">Price</th>
                      <th className="py-2 pr-3 font-medium">12M Ret</th>
                      <th className="py-2 pr-3 font-medium">Fwd P/E</th>
                      <th className="py-2 pr-3 font-medium">Beta</th>
                      <th className="py-2 font-medium">Fragility Reasons</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {payload.screener.crowdedOrFragile.map((row) => (
                      <tr key={row.ticker}>
                        <td className="py-2 pr-3 font-mono font-semibold">{row.ticker}</td>
                        <td className="py-2 pr-3 font-mono">${row.price.toFixed(2)}</td>
                        <td className="py-2 pr-3 font-mono">
                          {row.keyMetrics.ret12mPct !== null
                            ? `${row.keyMetrics.ret12mPct >= 0 ? "+" : ""}${row.keyMetrics.ret12mPct.toFixed(1)}%`
                            : "N/A"}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {row.keyMetrics.forwardPe !== null
                            ? `${row.keyMetrics.forwardPe.toFixed(1)}x`
                            : "N/A"}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {row.keyMetrics.beta?.toFixed(2) ?? "N/A"}
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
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
          <div className="bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs">
            <span>
              <strong>Safety Guardrails Active:</strong> Defined-risk templates only · Open Interest
              ≥ 500 · Spread ≤ 8% · DTE {payload.profile.optionsMinDte}–
              {payload.profile.optionsMaxDte} · Zero naked short options · Zero 0DTE.
            </span>
            <Link href="/settings" className="font-medium underline">
              Tier: Level {payload.effectiveOptionsPermissionLevel} (configure)
            </Link>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {payload.optionIdeas.map((idea) => (
              <Card key={idea.id} data-testid={`option-idea-${idea.id}`} className="min-w-0">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <span className="font-mono">{idea.symbol}</span>
                        <span>{idea.strategyType}</span>
                        <Badge variant="outline">Level {idea.requiredLevel}</Badge>
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Spot ${idea.spotPrice.toFixed(2)} · Exp {idea.expirationDate} ({idea.dte}{" "}
                        DTE) · {idea.ivStatusLabel}
                      </CardDescription>
                    </div>
                    <Badge variant={idea.stance === "defensive" ? "warning" : "info"}>
                      {idea.stance.toUpperCase()}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="space-y-1">
                    {idea.legs.map((l) => (
                      <div
                        key={l.id}
                        className="bg-muted/25 flex items-center justify-between rounded border px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <span>
                          {l.side.toUpperCase()} {l.contracts}x {l.strike.toFixed(1)}{" "}
                          {l.optionType.toUpperCase()}
                        </span>
                        <span>
                          @${l.premium.toFixed(2)} · IV {l.ivPct.toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="bg-muted/20 grid grid-cols-2 gap-2 rounded-lg border p-2.5 sm:grid-cols-4">
                    <div>
                      <div className="text-muted-foreground text-[10px]">Max Loss (Bounded)</div>
                      <div className="font-mono font-bold text-rose-600 dark:text-rose-400">
                        {fmtSignedDollars(idea.maxLossUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-[10px]">Max Gain</div>
                      <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {fmtSignedDollars(idea.maxGainUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-[10px]">Breakeven(s)</div>
                      <div className="font-mono font-bold">
                        {idea.breakevens.map((b) => `$${b.toFixed(2)}`).join(" / ") || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground text-[10px]">Lognormal PoP</div>
                      <div className="font-mono font-bold">
                        {idea.probabilityOfProfitPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-muted-foreground flex items-center justify-between text-[11px]">
                      <span className="font-medium">
                        Scenario Payoff (depends on model probabilities):
                      </span>
                      <span className="font-mono">
                        Exp:{" "}
                        {idea.expectedScenarioPayoffUsd !== null
                          ? fmtSignedDollars(idea.expectedScenarioPayoffUsd)
                          : "N/A"}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1 text-center font-mono text-[10px]">
                      {idea.scenarioPayoffs.map((s) => (
                        <div key={s.scenarioId} className="bg-muted/20 rounded border px-1 py-1">
                          <div className="text-muted-foreground">
                            {s.scenarioId} ({(s.probability * 100).toFixed(0)}%)
                          </div>
                          <div
                            className={
                              s.pnlMidUsd >= 0
                                ? "font-semibold text-emerald-600 dark:text-emerald-400"
                                : "font-semibold text-rose-600 dark:text-rose-400"
                            }
                          >
                            {fmtSignedDollars(s.pnlMidUsd)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <p className="text-muted-foreground">{idea.whyFitsRegime}</p>
                  <p className="text-muted-foreground text-[11px]">
                    <strong>Exit/Invalidation:</strong> {idea.invalidationAndExit}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <span className="text-muted-foreground text-[11px]">
                      {idea.liquiditySummary} · {idea.sourceName} (
                      {formatDisplayTime(idea.fetchedAtUtc, timezone)})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openIdeaInPayoffLab(idea)}
                    >
                      Load in Payoff Lab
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
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {payload.screener.defensiveIdeas.map((item) => (
            <Card key={item.ticker} className="min-w-0">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="font-mono text-base">{item.ticker}</CardTitle>
                    <CardDescription className="text-xs">{item.name}</CardDescription>
                  </div>
                  <Badge variant="outline">{item.category.replace("_", " ")}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p className="text-muted-foreground">{item.role}</p>
                <div className="bg-muted/25 grid grid-cols-2 gap-2 rounded border p-2 font-mono text-[11px]">
                  <div>Price: {item.price !== null ? `$${item.price.toFixed(2)}` : "N/A"}</div>
                  <div>Beta: {item.beta !== null ? item.beta.toFixed(2) : "N/A"}</div>
                  <div>
                    1Y DD:{" "}
                    {item.maxDrawdown1yPct !== null
                      ? `${item.maxDrawdown1yPct.toFixed(1)}%`
                      : "N/A"}
                  </div>
                  <div>{item.yieldOrRetLabel}</div>
                </div>
                <div className="text-muted-foreground text-[11px]">
                  {item.sourceName} {item.asOfDate ? `(${item.asOfDate})` : ""}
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

      <p className="text-muted-foreground border-t pt-3 text-center text-xs">
        <Activity className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
        Educational research tool only — not personalized financial advice. Every probability and
        scenario estimate depends on model inputs.
      </p>
    </div>
  );
}
