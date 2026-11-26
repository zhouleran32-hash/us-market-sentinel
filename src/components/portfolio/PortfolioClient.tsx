"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Lock, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  formatAsOf,
  formatCount,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRatio,
  formatScore,
} from "@/lib/format";
import type { PortfolioDashboardPayload } from "@/lib/opportunities/store";
import { summarizePortfolioPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface PortfolioClientProps {
  initialPayload: PortfolioDashboardPayload;
  timezone: DisplayTimezone;
}

function fmtSignedDollars(val: number): string {
  return formatCurrency(val, { decimals: 0, signed: true });
}

export function PortfolioClient({ initialPayload, timezone }: PortfolioClientProps) {
  const [payload, setPayload] = React.useState(initialPayload);
  const [ticker, setTicker] = React.useState("");
  const [shares, setShares] = React.useState("100");
  const [costBasis, setCostBasis] = React.useState("");
  const [sector, setSector] = React.useState("");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const { summary } = payload;

  async function handleSaveHolding(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.trim().toUpperCase(),
          shares: Number(shares),
          costBasis: Number(costBasis),
          sector: sector.trim() || null,
          note: note.trim() || null,
        }),
      });
      const json = (await res.json()) as PortfolioDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setTicker("");
      setCostBasis("");
      setSector("");
      setNote("");
      setMessage("Saved position locally to SQLite.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save holding");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/portfolio?id=${id}`, { method: "DELETE" });
      const json = (await res.json()) as PortfolioDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setMessage("Removed holding from local portfolio.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    }
  }

  async function handleRefreshQuotes() {
    setRefreshing(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh_quotes" }),
      });
      const json = (await res.json()) as PortfolioDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setMessage("Refreshed live quotes, 1-year betas, and SPY hedge pricing.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  }

  const shock20 = summary.drawdownShocks.find((s) => Math.abs(s.spxMovePct) === 20);
  const pageSummary = summarizePortfolioPage({
    holdingsCount: summary.positions.length,
    totalValueUsd: summary.totalMarketValueUsd,
    beta: summary.portfolioBetaVsSpy,
    stress20LossUsd: shock20 ? shock20.estimatedDollarPnl : 0,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Portfolio Stress Test & Hedge Assistant"
        subtitle={`Manual local holdings tracker with 1-year regression beta, −10%/−20%/−30% drawdown estimates, Scenario A–E outcomes, and budgeted put-spread hedges (${timezone} display).`}
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant="success" className="gap-1.5">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Local SQLite only</span>
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              Data as of {formatAsOf(payload.asOfDate)}
            </Badge>
          </>
        }
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={handleRefreshQuotes}
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Updating..." : "Refresh quotes & betas"}</span>
          </Button>
        }
      />

      <p className="text-muted-foreground text-sm">
        Hedge budget cap:{" "}
        <strong className="text-foreground tabular-nums">
          {formatPercent(payload.profile.hedgeBudgetPct, { decimals: 1 })} (
          {formatCurrency(summary.hedgeBudgetUsd, { decimals: 0 })})
        </strong>{" "}
        · Composite risk score:{" "}
        <strong className="text-foreground tabular-nums">
          {formatScore(payload.compositeRiskScore)} out of 10
        </strong>{" "}
        ·{" "}
        <Link href="/settings" className="text-foreground underline underline-offset-4">
          Configure profile and reserve cash
        </Link>
      </p>

      <div className="flex items-center gap-2.5 rounded-lg border border-sky-600/35 bg-sky-500/10 px-4 py-3 text-sm text-sky-950 dark:text-sky-200">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{summary.privacyGuarantee}</span>
      </div>

      {summary.concentrationWarning ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-600/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{summary.concentrationWarning}</span>
        </div>
      ) : null}

      {/* Top KPI Cards */}
      <div className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Tracked market value</CardDescription>
            <CardTitle
              data-testid="portfolio-total-value"
              className="text-3xl font-bold tracking-tight tabular-nums"
            >
              {formatCurrency(summary.totalMarketValueUsd, { decimals: 0 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm tabular-nums">
            Cost basis {formatCurrency(summary.totalCostBasisUsd, { decimals: 0 })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Unrealized profit / loss</CardDescription>
            <CardTitle
              className={`text-3xl font-bold tracking-tight tabular-nums ${
                summary.totalUnrealizedPnlUsd >= 0
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-red-700 dark:text-red-300"
              }`}
            >
              {fmtSignedDollars(summary.totalUnrealizedPnlUsd)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm tabular-nums">
            {formatPercent(summary.totalUnrealizedPnlPct, { decimals: 1, signed: true })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">1-year beta vs SPY</CardDescription>
            <CardTitle
              data-testid="portfolio-beta"
              className="text-3xl font-bold tracking-tight tabular-nums"
            >
              {formatRatio(summary.portfolioBetaVsSpy, { decimals: 2 })}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            Across {formatCount(summary.betaWeightedPositionsCount, "tracked holding")}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Largest position weight</CardDescription>
            <CardTitle className="text-3xl font-bold tracking-tight tabular-nums">
              {summary.topHoldingTicker ? (
                <>
                  <span className="font-mono">{summary.topHoldingTicker}</span>{" "}
                  <span>({formatPercent(summary.topHoldingWeightPct, { decimals: 1 })})</span>
                </>
              ) : (
                "None"
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm">
            Protected reserve configured in Settings
          </CardContent>
        </Card>
      </div>

      {/* Add / Edit Local Holding Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Add or Update Local Holding</CardTitle>
          <CardDescription className="text-sm">
            Saved locally in SQLite. Holdings with 100 or more shares automatically unlock Covered
            Call and Collar analysis.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSaveHolding} className="grid gap-3 sm:grid-cols-6 sm:items-end">
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Ticker</span>
              <Input
                required
                placeholder="AAPL"
                aria-label="Holding Ticker"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Shares</span>
              <Input
                required
                type="number"
                step="0.01"
                min="0.01"
                aria-label="Holding Shares"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Cost basis ($)</span>
              <Input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="215.00"
                aria-label="Holding Cost Basis"
                value={costBasis}
                onChange={(e) => setCostBasis(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Sector (optional)</span>
              <Input
                placeholder="Technology"
                aria-label="Holding Sector"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Note (optional)</span>
              <Input
                placeholder="Core holding"
                aria-label="Holding Note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={saving}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? "Saving..." : "Save Holding"}</span>
            </Button>
          </form>
          {message ? (
            <div className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
              {message}
            </div>
          ) : null}
          {errorMsg ? (
            <div className="text-sm font-medium text-red-700 dark:text-red-300">{errorMsg}</div>
          ) : null}
        </CardContent>
      </Card>

      {/* Holdings Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            Current Local Holdings ({summary.positions.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          {summary.positions.length === 0 ? (
            <div className="text-muted-foreground py-6 text-center text-sm">
              No holdings added yet. Add a ticker above to compute portfolio beta, drawdown stress,
              and defined-risk hedges.
            </div>
          ) : (
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs">
                  <th className="py-2.5 pr-3 font-medium">Ticker</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Shares</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Cost basis</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Current price</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Market value</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Weight</th>
                  <th className="py-2.5 pr-3 text-right font-medium">1-year beta</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Unrealized P&amp;L</th>
                  <th className="py-2.5 pr-3 font-medium">Options tier</th>
                  <th className="py-2.5 text-right font-medium">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {summary.positions.map((pos) => (
                  <tr key={pos.id} data-testid={`holding-row-${pos.ticker}`}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{pos.ticker}</td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatNumber(pos.shares, { decimals: 0 })}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatCurrency(pos.costBasis, { decimals: 2 })}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {pos.currentPrice !== null
                        ? formatCurrency(pos.currentPrice, { decimals: 2 })
                        : "Unavailable"}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold">
                      {formatCurrency(pos.marketValueUsd ?? 0, { decimals: 0 })}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatPercent(pos.weightPct, { decimals: 1 })}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatRatio(pos.betaVsSpy, { decimals: 2 })}
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right font-semibold ${
                        (pos.unrealizedPnlUsd ?? 0) >= 0
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-red-700 dark:text-red-300"
                      }`}
                    >
                      {fmtSignedDollars(pos.unrealizedPnlUsd ?? 0)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {pos.eligibleForCoveredCall ? (
                        <Badge variant="success">Covered call ready</Badge>
                      ) : (
                        <Badge variant="outline">&lt;100 shares</Badge>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(pos.id)}
                        aria-label={`Delete ${pos.ticker}`}
                      >
                        <Trash2
                          className="h-4 w-4 text-red-700 dark:text-red-300"
                          aria-hidden="true"
                        />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Stress Tests & Near-Term Scenario Impact */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">
              Drawdown Stress Test (−10% / −20% / −30% S&amp;P 500)
            </CardTitle>
            <CardDescription className="text-sm">
              Estimated dollar loss weighted by your portfolio beta of{" "}
              {formatRatio(summary.portfolioBetaVsSpy, { decimals: 2 })}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {summary.drawdownShocks.map((shock) => (
              <div
                key={shock.shockLabel}
                data-testid={`stress-shock-${Math.abs(shock.spxMovePct)}`}
                className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold">{shock.shockLabel}</div>
                  <div className="text-muted-foreground text-xs tabular-nums">
                    Estimated portfolio move{" "}
                    {formatPercent(shock.estimatedPortfolioMovePct, { decimals: 1, signed: true })}{" "}
                    · Ending value {formatCurrency(shock.estimatedEndingValueUsd, { decimals: 0 })}
                  </div>
                </div>
                <span className="font-bold text-red-700 tabular-nums dark:text-red-300">
                  {fmtSignedDollars(shock.estimatedDollarPnl)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Near-Term Scenario A–E Portfolio Impact</CardTitle>
            <CardDescription className="text-sm">
              Projected outcomes using near-term scenario odds and 1-year beta.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {summary.scenarioOutcomes.map((sc) => (
              <div
                key={sc.scenarioId}
                className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold">
                    {sc.title} ({formatPercent(sc.probabilityPct, { decimals: 0 })})
                  </div>
                  <div className="text-muted-foreground text-xs tabular-nums">
                    S&amp;P 500 midpoint{" "}
                    {formatPercent(sc.spxMidMovePct, { decimals: 1, signed: true })} · Ending value{" "}
                    {formatCurrency(sc.estimatedEndingValueUsd, { decimals: 0 })}
                  </div>
                </div>
                <span
                  className={`font-bold tabular-nums ${
                    sc.estimatedDollarPnl >= 0
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-red-700 dark:text-red-300"
                  }`}
                >
                  {fmtSignedDollars(sc.estimatedDollarPnl)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Hedge Assistant: Defined-Risk Put Spread + Non-Option Alternatives */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">
              Hedge Assistant: Defined-Risk Put Spread (90 to 180 Days)
            </CardTitle>
            <CardDescription className="text-sm">
              Capped within your {formatPercent(payload.profile.hedgeBudgetPct, { decimals: 1 })}{" "}
              annual hedge budget ({formatCurrency(summary.hedgeBudgetUsd, { decimals: 0 })}).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {summary.putSpreadProposal ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info">
                    {summary.putSpreadProposal.contracts}× {summary.putSpreadProposal.hedgeSymbol}{" "}
                    {summary.putSpreadProposal.longStrike}/{summary.putSpreadProposal.shortStrike}{" "}
                    put spread
                  </Badge>
                  <Badge
                    variant={summary.putSpreadProposal.withinHedgeBudget ? "success" : "warning"}
                  >
                    Debit {formatCurrency(summary.putSpreadProposal.totalDebitUsd, { decimals: 0 })}{" "}
                    ({formatPercent(summary.putSpreadProposal.debitPctOfPortfolio, { decimals: 2 })}
                    )
                  </Badge>
                </div>
                <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                  {summary.putSpreadProposal.summary}
                </p>
                <div className="bg-muted/25 grid grid-cols-1 gap-3 rounded-lg border p-3.5 tabular-nums sm:grid-cols-3">
                  <div>
                    <div className="text-muted-foreground text-xs">At −10% S&amp;P 500</div>
                    <div className="mt-0.5 font-bold">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus10PctUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">At −20% S&amp;P 500</div>
                    <div className="mt-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus20PctUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">At −30% maximum spread</div>
                    <div className="mt-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus30PctUsd)}
                    </div>
                  </div>
                </div>
                <div className="text-muted-foreground text-xs">
                  {summary.putSpreadProposal.sourceName} · Expires{" "}
                  {formatAsOf(summary.putSpreadProposal.expirationDate)} (
                  {formatCount(summary.putSpreadProposal.dte, "day")} to expiry)
                </div>
              </>
            ) : (
              <div className="text-muted-foreground">
                Refresh live quotes to price a put-spread hedge quote.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Non-Option Hedge Alternatives</CardTitle>
            <CardDescription className="text-sm">
              Zero-decay portfolio adjustments compared against buying put options.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {summary.nonOptionAlternatives.map((alt) => (
              <div key={alt.id} className="bg-muted/25 space-y-1.5 rounded-lg border p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{alt.title}</span>
                  <Badge variant="outline" className="tabular-nums">
                    Saves about{" "}
                    {formatCurrency(alt.estimatedSavingsAt20PctCrashUsd, { decimals: 0 })} in a −20%
                    drop
                  </Badge>
                </div>
                <p className="text-muted-foreground leading-relaxed">{alt.actionSummary}</p>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  <strong className="text-foreground">Trade-off:</strong> {alt.tradeOff}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <p className="text-muted-foreground border-t pt-4 text-center text-xs">
        Educational portfolio stress tool only — no brokerage connections and no automated order
        execution.
      </p>
    </div>
  );
}
