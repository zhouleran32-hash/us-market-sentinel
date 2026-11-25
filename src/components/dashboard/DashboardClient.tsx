"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BellRing,
  Calendar,
  HeartPulse,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { MarketTimeSeriesChart } from "@/components/charts/MarketTimeSeriesChart";
import { RiskHeroGauge } from "@/components/charts/RiskHeroGauge";
import { ProbabilityCardsRow } from "@/components/dashboard/ProbabilityCardsRow";
import { IndicatorTileCard } from "@/components/indicators/IndicatorTileCard";
import { DailyBriefingCard } from "@/components/news/DailyBriefingCard";
import { TopNewsCard } from "@/components/news/TopNewsCard";
import { CategoryBarsCard } from "@/components/risk/CategoryBarsCard";
import { TopContributorsCard } from "@/components/risk/TopContributorsCard";
import { WhatChangedWaterfall } from "@/components/risk/WhatChangedWaterfall";
import { NearTermStrip } from "@/components/scenarios/NearTermStrip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CalendarEventItem } from "@/lib/calendar/events";
import type { IndicatorTileView } from "@/lib/ingestion/store";
import type { AppOperatingMode } from "@/lib/mode";
import type { NewsDashboardPayload } from "@/lib/news/types";
import type { AnalogReport } from "@/lib/risk/analogs";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import type { NearTermScenarioReport } from "@/lib/scenarios/types";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface DashboardClientProps {
  initialTiles: IndicatorTileView[];
  initialRisk: RiskDashboardPayload;
  initialCalibration: CalibrationReport;
  initialAnalogs: AnalogReport;
  initialNearTerm: NearTermScenarioReport;
  initialNews: NewsDashboardPayload;
  initialNewsOverlayEnabled: boolean;
  initialNext7DaysEvents?: CalendarEventItem[];
  initialActiveAlertCount?: number;
  initialMode: AppOperatingMode;
  initialHasFredKey: boolean;
  timezone: DisplayTimezone;
  watchlistPreview: string[];
}

export function DashboardClient({
  initialTiles,
  initialRisk,
  initialCalibration,
  initialAnalogs,
  initialNearTerm,
  initialNews,
  initialNewsOverlayEnabled,
  initialNext7DaysEvents = [],
  initialActiveAlertCount = 0,
  initialMode,
  initialHasFredKey,
  timezone,
  watchlistPreview,
}: DashboardClientProps) {
  const [tiles, setTiles] = React.useState<IndicatorTileView[]>(initialTiles);
  const [risk, setRisk] = React.useState<RiskDashboardPayload>(initialRisk);
  const [calibration, setCalibration] = React.useState<CalibrationReport>(initialCalibration);
  const [analogs, setAnalogs] = React.useState<AnalogReport>(initialAnalogs);
  const [nearTerm, setNearTerm] = React.useState<NearTermScenarioReport>(initialNearTerm);
  const [news, setNews] = React.useState<NewsDashboardPayload>(initialNews);
  const [newsOverlayEnabled, setNewsOverlayEnabled] =
    React.useState<boolean>(initialNewsOverlayEnabled);
  const [syncing, setSyncing] = React.useState(false);
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null);
  const [chartRefresh, setChartRefresh] = React.useState(0);

  const pulseTiles = tiles.filter((t) => t.isDashboardPulse);
  const populatedCount = tiles.filter((t) => t.value !== null).length;

  const reloadAll = React.useCallback(async () => {
    const [indRes, riskRes, p3Res, p4Res, newsRes] = await Promise.all([
      fetch("/api/indicators", { cache: "no-store" }),
      fetch("/api/risk", { cache: "no-store" }),
      fetch("/api/methodology", { cache: "no-store" }),
      fetch("/api/scenarios", { cache: "no-store" }),
      fetch("/api/news", { cache: "no-store" }),
    ]);
    if (indRes.ok) {
      const json = (await indRes.json()) as { tiles: IndicatorTileView[] };
      setTiles(json.tiles);
    }
    if (riskRes.ok) {
      const json = (await riskRes.json()) as RiskDashboardPayload;
      setRisk(json);
    }
    if (p3Res.ok) {
      const json = (await p3Res.json()) as {
        calibration?: CalibrationReport;
        analogs?: AnalogReport;
      };
      if (json.calibration) setCalibration(json.calibration);
      if (json.analogs) setAnalogs(json.analogs);
    }
    if (p4Res.ok) {
      const json = (await p4Res.json()) as {
        bundle?: { nearTerm?: NearTermScenarioReport };
      };
      if (json.bundle?.nearTerm) setNearTerm(json.bundle.nearTerm);
    }
    if (newsRes.ok) {
      const json = (await newsRes.json()) as NewsDashboardPayload;
      setNews(json);
    }
  }, []);

  async function handleToggleOverlayPersist(nextEnabled: boolean) {
    setNewsOverlayEnabled(nextEnabled);
    try {
      const res = await fetch("/api/settings/news", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overlayEnabled: nextEnabled }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          news: NewsDashboardPayload;
          risk: RiskDashboardPayload;
        };
        setNews(json.news);
        setRisk(json.risk);
      }
    } catch {
      // Keep local UI responsive even on transient error.
    }
  }

  React.useEffect(() => {
    if (initialMode === "DEMO") return;
    const timer = window.setInterval(() => {
      void reloadAll();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [initialMode, reloadAll]);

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
      setSyncMessage(
        `Synced ${totalPts.toLocaleString("en-US")} data points & updated risk score.`
      );
      await reloadAll();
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
                ? " from live market, CBOE, Shiller, SSGA, and FRED API feeds."
                : " from live Yahoo, CBOE, Shiller, SSGA, and official FRED public CSV feeds."}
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
            href="/risk"
            className="hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium transition-colors"
          >
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span>Risk Breakdown</span>
          </Link>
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

      {/* Row 1: Primary Time-Series Chart + Hero Risk Gauge */}
      <section
        aria-label="Primary market chart and composite crash-risk gauge"
        className="grid gap-4 lg:grid-cols-12"
      >
        <MarketTimeSeriesChart refreshSignal={chartRefresh} />

        <div className="lg:col-span-4">
          <RiskHeroGauge
            risk={risk}
            newsOverlayEnabled={newsOverlayEnabled}
            onToggleNewsOverlay={(next) => void handleToggleOverlayPersist(next)}
          />
        </div>
      </section>

      {/* Three Calibrated Headline Probability Cards (Phase 3) */}
      <ProbabilityCardsRow calibration={calibration} />

      {/* Near-Term 1-3M Scenario Strip + Early Warning Lights (Phase 4) */}
      <NearTermStrip nearTerm={nearTerm} compact />

      {/* Row 2: What Changed Waterfall + 9 Risk Pillar Bars */}
      <section
        aria-label="Risk attribution waterfall and category pillar breakdown"
        className="grid gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-6">
          <WhatChangedWaterfall risk={risk} />
        </div>
        <div className="lg:col-span-6">
          <CategoryBarsCard
            categories={risk.current.categories}
            confluenceAdj={risk.current.confluenceAdj}
            reliefAdj={risk.current.reliefAdj}
          />
        </div>
      </section>

      {/* Row 3: Top 5 Risk Contributors + Probabilities Preview & Watchlist */}
      <section
        aria-label="Top risk contributors, calibrated probabilities status, and watchlist"
        className="grid gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-7">
          <TopContributorsCard indicators={risk.current.indicators} />
        </div>

        <div className="flex flex-col gap-4 lg:col-span-5">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Closest Historical Analogs</CardTitle>
                <Link
                  href="/history"
                  className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
                >
                  Open History &amp; Analogs
                </Link>
              </div>
              <CardDescription>
                Top {analogs.analogCount} separated expanding-window matches (min{" "}
                {analogs.minSpacingTradingDays} trading days apart)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {analogs.topAnalogs.slice(0, 3).map((match) => (
                <div
                  key={match.date}
                  className="flex items-center justify-between border-b pb-1.5 last:border-b-0 last:pb-0"
                >
                  <div>
                    <span className="font-mono font-semibold">{match.date}</span>
                    <span className="text-muted-foreground ml-2">
                      ({match.similarityPct}% match)
                    </span>
                  </div>
                  <span className="font-mono tabular-nums">
                    6M {match.forwardReturns["6M"] ?? "—"}% / DD -
                    {match.forwardMaxDrawdowns["6M"] ?? "—"}%
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <TrendingUp className="h-4 w-4 text-sky-500" aria-hidden="true" />
                  <span>Tracked Watchlist</span>
                </CardTitle>
                <Link
                  href="/settings"
                  className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
                >
                  Settings
                </Link>
              </div>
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

      {/* Row 3B: Top 5 Market-Moving News Stories + Today's Daily Briefing (Phase 5) */}
      <section
        aria-label="Top market-moving news stories and daily briefing"
        className="grid gap-4 lg:grid-cols-12"
      >
        <div className="min-w-0 lg:col-span-7">
          <TopNewsCard stories={news.stories} overlay={news.overlay} />
        </div>
        <div className="min-w-0 lg:col-span-5">
          <DailyBriefingCard
            briefing={news.briefing}
            timezone={timezone}
            compact
            onBriefingUpdated={(b) => setNews((prev) => ({ ...prev, briefing: b }))}
          />
        </div>
      </section>

      {/* Row 4: Key Market & Credit Pulse Grid */}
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

      {/* Row 5: Secondary Status Row */}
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
                <Calendar className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span>Next 7 Days Events &amp; Alert Rules</span>
              </CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant={initialActiveAlertCount > 0 ? "warning" : "success"}>
                  <BellRing className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {initialActiveAlertCount} active alert{initialActiveAlertCount === 1 ? "" : "s"}
                  </span>
                </Badge>
                <Link
                  href="/calendar"
                  className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
                >
                  Open Calendar
                </Link>
              </div>
            </div>
            <CardDescription>
              {initialNext7DaysEvents.length > 0
                ? initialNext7DaysEvents
                    .slice(0, 3)
                    .map((ev) => `${ev.eventDate}: ${ev.title}`)
                    .join(" · ")
                : "No major macro FOMC or tracked earnings scheduled in the next 7 days."}
            </CardDescription>
          </CardHeader>
        </Card>
      </section>
    </div>
  );
}
