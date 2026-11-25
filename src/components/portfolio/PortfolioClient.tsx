"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Lock, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PortfolioDashboardPayload } from "@/lib/opportunities/store";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface PortfolioClientProps {
  initialPayload: PortfolioDashboardPayload;
  timezone: DisplayTimezone;
}

function fmtSignedDollars(val: number): string {
  const prefix = val >= 0 ? "+" : "-";
  return `${prefix}$${Math.abs(val).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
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
      setMessage("Refreshed live quotes, empirical 1Y betas & SPY hedge chain.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">
              Portfolio Stress Test & Hedge Assistant
            </h1>
            <Badge variant="success" className="gap-1">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>Local SQLite Only</span>
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm">
            Manual holdings tracker with 1Y SPY regression beta, drawdown stress at -10%/-20%/-30%,
            Scenario A–E P&L, and defined-risk put-spread hedges under your budget.
          </p>
          <p className="text-muted-foreground text-xs">
            As of {payload.asOfDate} ({timezone}) · Hedge Budget Cap{" "}
            {payload.profile.hedgeBudgetPct}% ($
            {summary.hedgeBudgetUsd.toLocaleString("en-US")}) · Composite Risk{" "}
            {payload.compositeRiskScore.toFixed(2)}/10 ·{" "}
            <Link href="/settings" className="underline">
              Configure profile & reserve cash
            </Link>
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={handleRefreshQuotes}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{refreshing ? "Updating..." : "Refresh Live Quotes & Betas"}</span>
        </Button>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-900 dark:text-sky-200">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{summary.privacyGuarantee}</span>
      </div>

      {summary.concentrationWarning ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{summary.concentrationWarning}</span>
        </div>
      ) : null}

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">Tracked Market Value</CardDescription>
            <CardTitle data-testid="portfolio-total-value" className="font-mono text-2xl">
              ${summary.totalMarketValueUsd.toLocaleString("en-US")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Cost basis ${summary.totalCostBasisUsd.toLocaleString("en-US")}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">Unrealized P&L</CardDescription>
            <CardTitle
              className={`font-mono text-2xl ${
                summary.totalUnrealizedPnlUsd >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {fmtSignedDollars(summary.totalUnrealizedPnlUsd)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground font-mono text-xs">
            {summary.totalUnrealizedPnlPct >= 0 ? "+" : ""}
            {summary.totalUnrealizedPnlPct.toFixed(1)}%
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">1Y Empirical Beta vs SPY</CardDescription>
            <CardTitle data-testid="portfolio-beta" className="font-mono text-2xl">
              {summary.portfolioBetaVsSpy.toFixed(2)}x
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Across {summary.betaWeightedPositionsCount} tracked holdings
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs">Top Position Weight</CardDescription>
            <CardTitle className="font-mono text-2xl">
              {summary.topHoldingTicker
                ? `${summary.topHoldingTicker} (${summary.topHoldingWeightPct.toFixed(1)}%)`
                : "None"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Protected reserve note in Settings
          </CardContent>
        </Card>
      </div>

      {/* Add / Edit Local Holding Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add or Update Local Holding</CardTitle>
          <CardDescription className="text-xs">
            Saved directly in your local database. Holdings with ≥100 shares automatically unlock
            Covered Call and Collar analysis.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleSaveHolding} className="grid gap-3 sm:grid-cols-6 sm:items-end">
            <label className="space-y-1 text-xs">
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
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Shares</span>
              <Input
                required
                type="number"
                step="0.01"
                min="0.01"
                aria-label="Holding Shares"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Cost Basis ($)</span>
              <Input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="215.00"
                aria-label="Holding Cost Basis"
                value={costBasis}
                onChange={(e) => setCostBasis(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Sector (optional)</span>
              <Input
                placeholder="Technology"
                aria-label="Holding Sector"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Note (optional)</span>
              <Input
                placeholder="Core compounder"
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
            <div className="text-xs text-emerald-700 dark:text-emerald-300">{message}</div>
          ) : null}
          {errorMsg ? (
            <div className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</div>
          ) : null}
        </CardContent>
      </Card>

      {/* Holdings Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Current Local Holdings ({summary.positions.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          {summary.positions.length === 0 ? (
            <div className="text-muted-foreground py-6 text-center text-xs">
              No holdings added yet. Add a ticker above to calculate beta, -10%/-20%/-30% crash
              exposure, and defined-risk hedges.
            </div>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th className="py-2 pr-3 font-medium">Ticker</th>
                  <th className="py-2 pr-3 font-medium">Shares</th>
                  <th className="py-2 pr-3 font-medium">Cost</th>
                  <th className="py-2 pr-3 font-medium">Price</th>
                  <th className="py-2 pr-3 font-medium">Value</th>
                  <th className="py-2 pr-3 font-medium">Weight</th>
                  <th className="py-2 pr-3 font-medium">1Y Beta</th>
                  <th className="py-2 pr-3 font-medium">P&L</th>
                  <th className="py-2 pr-3 font-medium">Options Tier</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {summary.positions.map((pos) => (
                  <tr key={pos.id} data-testid={`holding-row-${pos.ticker}`}>
                    <td className="py-2 pr-3 font-mono font-semibold">{pos.ticker}</td>
                    <td className="py-2 pr-3 font-mono">{pos.shares}</td>
                    <td className="py-2 pr-3 font-mono">${pos.costBasis.toFixed(2)}</td>
                    <td className="py-2 pr-3 font-mono">
                      ${pos.currentPrice?.toFixed(2) ?? "N/A"}
                    </td>
                    <td className="py-2 pr-3 font-mono font-semibold">
                      ${pos.marketValueUsd?.toLocaleString("en-US") ?? "0"}
                    </td>
                    <td className="py-2 pr-3 font-mono">{pos.weightPct.toFixed(1)}%</td>
                    <td className="py-2 pr-3 font-mono">{pos.betaVsSpy.toFixed(2)}x</td>
                    <td
                      className={`py-2 pr-3 font-mono font-semibold ${
                        (pos.unrealizedPnlUsd ?? 0) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {fmtSignedDollars(pos.unrealizedPnlUsd ?? 0)}
                    </td>
                    <td className="py-2 pr-3">
                      {pos.eligibleForCoveredCall ? (
                        <Badge variant="success">Covered Call Ready</Badge>
                      ) : (
                        <Badge variant="outline">&lt;100 sh</Badge>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(pos.id)}
                        aria-label={`Delete ${pos.ticker}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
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
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">
              Drawdown Stress Test (-10% / -20% / -30% SPX)
            </CardTitle>
            <CardDescription className="text-xs">
              Beta-adjusted estimated loss using portfolio beta{" "}
              {summary.portfolioBetaVsSpy.toFixed(2)}x.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {summary.drawdownShocks.map((shock) => (
              <div
                key={shock.shockLabel}
                data-testid={`stress-shock-${Math.abs(shock.spxMovePct)}`}
                className="bg-muted/25 flex items-center justify-between rounded-lg border px-3 py-2"
              >
                <div>
                  <div className="font-semibold">{shock.shockLabel}</div>
                  <div className="text-muted-foreground text-[11px]">
                    Est. portfolio move {shock.estimatedPortfolioMovePct}% · Ending value $
                    {shock.estimatedEndingValueUsd.toLocaleString("en-US")}
                  </div>
                </div>
                <span className="font-mono text-sm font-bold text-rose-600 dark:text-rose-400">
                  {fmtSignedDollars(shock.estimatedDollarPnl)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">Near-Term Scenario A–E Portfolio Impact</CardTitle>
            <CardDescription className="text-xs">
              Depends on Phase 4 model probabilities and 1Y empirical beta.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {summary.scenarioOutcomes.map((sc) => (
              <div
                key={sc.scenarioId}
                className="bg-muted/25 flex items-center justify-between rounded-lg border px-3 py-2"
              >
                <div>
                  <div className="font-semibold">
                    {sc.title} ({sc.probabilityPct.toFixed(0)}%)
                  </div>
                  <div className="text-muted-foreground text-[11px]">
                    SPX mid {sc.spxMidMovePct >= 0 ? "+" : ""}
                    {sc.spxMidMovePct}% · Ending value $
                    {sc.estimatedEndingValueUsd.toLocaleString("en-US")}
                  </div>
                </div>
                <span
                  className={`font-mono text-sm font-bold ${
                    sc.estimatedDollarPnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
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
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">
              Hedge Assistant: Defined-Risk Put Spread (90–180 DTE)
            </CardTitle>
            <CardDescription className="text-xs">
              Bounded hedge capped within {payload.profile.hedgeBudgetPct}% budget ($
              {summary.hedgeBudgetUsd.toLocaleString("en-US")}).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {summary.putSpreadProposal ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info">
                    {summary.putSpreadProposal.contracts}x {summary.putSpreadProposal.hedgeSymbol}{" "}
                    {summary.putSpreadProposal.longStrike}/{summary.putSpreadProposal.shortStrike}{" "}
                    Put Spread
                  </Badge>
                  <Badge
                    variant={summary.putSpreadProposal.withinHedgeBudget ? "success" : "warning"}
                  >
                    Debit ${summary.putSpreadProposal.totalDebitUsd.toLocaleString("en-US")} (
                    {summary.putSpreadProposal.debitPctOfPortfolio}%)
                  </Badge>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {summary.putSpreadProposal.summary}
                </p>
                <div className="bg-muted/25 grid grid-cols-3 gap-2 rounded-lg border p-2.5 font-mono">
                  <div>
                    <div className="text-muted-foreground text-[10px]">-10% SPX Hedge</div>
                    <div className="font-bold">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus10PctUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">-20% SPX Hedge</div>
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus20PctUsd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">-30% Max Spread</div>
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      {fmtSignedDollars(summary.putSpreadProposal.crashPayoffMinus30PctUsd)}
                    </div>
                  </div>
                </div>
                <div className="text-muted-foreground text-[11px]">
                  {summary.putSpreadProposal.sourceName} · Exp{" "}
                  {summary.putSpreadProposal.expirationDate} ({summary.putSpreadProposal.dte} DTE)
                </div>
              </>
            ) : (
              <div className="text-muted-foreground">
                Refresh live quotes to construct a put-spread hedge quote.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">Non-Option Hedge Alternatives & Trade-Offs</CardTitle>
            <CardDescription className="text-xs">
              Concrete zero-decay portfolio adjustments vs options hedging.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {summary.nonOptionAlternatives.map((alt) => (
              <div key={alt.id} className="bg-muted/25 space-y-1 rounded-lg border p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{alt.title}</span>
                  <Badge variant="outline">
                    Saves ~${alt.estimatedSavingsAt20PctCrashUsd.toLocaleString("en-US")} at -20%
                  </Badge>
                </div>
                <p className="text-muted-foreground">{alt.actionSummary}</p>
                <p className="text-muted-foreground text-[11px]">
                  <strong>Trade-off:</strong> {alt.tradeOff}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <p className="text-muted-foreground border-t pt-3 text-center text-xs">
        Educational portfolio stress tool only — no brokerage connections and no automated order
        execution.
      </p>
    </div>
  );
}
