"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  GitBranch,
  HeartPulse,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { MarketTimeSeriesChart } from "@/components/charts/MarketTimeSeriesChart";
import { IndicatorTileCard } from "@/components/indicators/IndicatorTileCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { IndicatorTileView } from "@/lib/ingestion/store";
import type { AppOperatingMode } from "@/lib/mode";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface DashboardClientProps {
  initialTiles: IndicatorTileView[];
  initialMode: AppOperatingMode;
  initialHasFredKey: boolean;
  timezone: DisplayTimezone;
  watchlistPreview: string[];
}

export function DashboardClient({
  initialTiles,
  initialMode,
  initialHasFredKey,
  timezone,
  watchlistPreview,
}: DashboardClientProps) {
  const [tiles, setTiles] = React.useState<IndicatorTileView[]>(initialTiles);
  const [syncing, setSyncing] = React.useState(false);
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null);
  const [chartRefresh, setChartRefresh] = React.useState(0);

  const pulseTiles = tiles.filter((t) => t.isDashboardPulse);
  const populatedCount = tiles.filter((t) => t.value !== null).length;

  const reloadIndicators = React.useCallback(async () => {
    const res = await fetch("/api/indicators", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { tiles: IndicatorTileView[] };
      setTiles(json.tiles);
    }
  }, []);

  React.useEffect(() => {
    if (initialMode === "DEMO") return;
    const timer = window.setInterval(() => {
      void reloadIndicators();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [initialMode, reloadIndicators]);

  async function handleSyncNow() {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/ingest/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "all" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        outcomes?: Array<{ provider: string; pointsUpserted: number; status: string }>;
      };
      if (!res.ok || !json.ok) {
        setSyncMessage(json.error ?? "Sync encountered an issue. Check System Health.");
        return;
      }
      const totalPts = json.outcomes?.reduce((acc, item) => acc + item.pointsUpserted, 0) ?? 0;
      setSyncMessage(`Synced ${totalPts.toLocaleString("en-US")} data points across active feeds.`);
      await reloadIndicators();
      setChartRefresh((n) => n + 1);
    } catch {
      setSyncMessage("Network error during live sync. Please try again.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Market-Risk Command Center</h1>
          <p className="text-muted-foreground text-sm">
            {populatedCount} of {tiles.length} tracked indicators populated
            {initialMode === "DEMO"
              ? " from bundled DEMO fixtures."
              : initialHasFredKey
                ? " from live market, CBOE, Shiller, SSGA, and FRED feeds."
                : " from live Yahoo, CBOE, Shiller, and SSGA feeds (add FRED_API_KEY for Fed credit & macro)."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {initialMode !== "DEMO" ? (
            <Button type="button" onClick={handleSyncNow} disabled={syncing}>
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{syncing ? "Syncing Feeds..." : "Sync Live Data"}</span>
            </Button>
          ) : null}
          <Link
            href="/indicators"
            className="hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium transition-colors"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>All Indicators</span>
          </Link>
        </div>
      </div>

      {syncMessage ? (
        <div
          role="status"
          className="bg-card flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm"
        >
          <span>{syncMessage}</span>
          <Link href="/health" className="text-xs underline underline-offset-4">
            View Provider Health
          </Link>
        </div>
      ) : null}

      {/* Interactive Market Chart + Risk Score Preview */}
      <section
        aria-label="Primary market chart and risk summary"
        className="grid gap-4 lg:grid-cols-12"
      >
        <MarketTimeSeriesChart refreshSignal={chartRefresh} />

        <div className="flex flex-col gap-4 lg:col-span-4">
          <Card className="flex-1">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <span>Composite Risk Score</span>
                </CardTitle>
                <Badge variant="outline">Phase 2</Badge>
              </div>
              <CardDescription>
                Transparent 0–10 composite across 9 macro, credit, valuation, volatility, and trend
                categories.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="bg-muted/50 flex items-baseline justify-between rounded-lg border p-4">
                <div>
                  <div className="font-mono text-3xl font-semibold tabular-nums">N/A</div>
                  <div className="text-muted-foreground mt-1 text-xs">
                    Risk scoring engine unlocks in Phase 2
                  </div>
                </div>
                <Badge variant="warning">Scoring Pending</Badge>
              </div>

              <div className="space-y-2 border-t pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">P(≥10% drop in 3m)</span>
                  <span className="font-mono">Phase 3</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">P(≥20% drop in 6m)</span>
                  <span className="font-mono">Phase 3</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">P(≥30% drop in 12m)</span>
                  <span className="font-mono">Phase 3</span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <TrendingUp className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span>Tracked Watchlist</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {watchlistPreview.map((symbol) => (
                <Badge key={symbol} variant="default" className="font-mono">
                  {symbol}
                </Badge>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Key Market & Credit Pulse Grid */}
      <section aria-label="Live market pulse indicators" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Activity className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>Key Market, Credit &amp; Valuation Pulse</span>
          </h2>
          <Link
            href="/indicators"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs underline underline-offset-4"
          >
            <span>Explore all {tiles.length} indicators</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {pulseTiles.map((tile) => (
            <IndicatorTileCard key={tile.id} tile={tile} timezone={timezone} />
          ))}
        </div>
      </section>

      {/* Clean Secondary Status Row */}
      <section
        aria-label="Data pipeline and upcoming modules"
        className="grid gap-4 md:grid-cols-2"
      >
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                <span>Data Feeds &amp; Scheduler</span>
              </CardTitle>
              <Link
                href="/health"
                className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
              >
                Open Health Monitor
              </Link>
            </div>
            <CardDescription>
              Background scheduler refreshes market quotes every 3m during US market hours (1h
              outside), FRED every 2h weekdays, and CBOE/Shiller daily.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span>Next Build Milestones</span>
              </CardTitle>
              <Badge variant="outline">Phases 2–7</Badge>
            </div>
            <CardDescription>
              Phase 2 unlocks the 0–10 composite risk score and math waterfall; Phase 3 adds
              1871+/1950+ crash analogs and calibrated drawdown probabilities.
            </CardDescription>
          </CardHeader>
        </Card>
      </section>
    </div>
  );
}
