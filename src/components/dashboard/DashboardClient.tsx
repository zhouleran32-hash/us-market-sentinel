"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BellRing,
  Calendar,
  FlaskConical,
  HeartPulse,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { MarketTimeSeriesChart } from "@/components/charts/MarketTimeSeriesChart";
import { RiskHeroGauge } from "@/components/charts/RiskHeroGauge";
import { ProbabilityCardsRow } from "@/components/dashboard/ProbabilityCardsRow";
import { IndicatorTileCard } from "@/components/indicators/IndicatorTileCard";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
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
import { formatAsOf, formatPercent } from "@/lib/format";
import type { IndicatorTileView } from "@/lib/ingestion/store";
import type { AppOperatingMode } from "@/lib/mode";
import type { NewsDashboardPayload } from "@/lib/news/types";
import type { QuantConsensusSummary } from "@/lib/quant/types";
import type { AnalogReport } from "@/lib/risk/analogs";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import type { NearTermScenarioReport } from "@/lib/scenarios/types";
import { summarizeDashboardPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface DashboardClientProps {
  initialTiles: IndicatorTileView[];
  initialRisk: RiskDashboardPayload;
  initialCalibration: CalibrationReport;
  initialAnalogs: AnalogReport;
  initialNearTerm: NearTermScenarioReport;
  initialNews: NewsDashboardPayload;
  initialNewsOverlayEnabled: boolean;
  initialQuantConsensus?: QuantConsensusSummary | null;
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
  initialQuantConsensus = null,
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
        `Synced ${totalPts.toLocaleString("en-US")} data points and updated risk score.`
      );
      await reloadAll();
      setChartRefresh((n) => n + 1);
    } catch {
      setSyncMessage("Network error during live sync. Please try again.");
    } finally {
      setSyncing(false);
    }
  }

  const topPillar = [...risk.current.categories].sort(
    (a, b) => (b.score10 ?? -1) - (a.score10 ?? -1)
  )[0];
  const dominantScenario = [...nearTerm.scenarios].sort(
    (a, b) => b.probabilityPct - a.probabilityPct
  )[0];
  const prob10in3m = calibration.headlineCards.find((c) => c.horizon === "3m")?.tiltedProbPct;

  const todaySummary = summarizeDashboardPage({
    compositeScore: newsOverlayEnabled ? risk.current.compositeScore : risk.current.quantScore,
    bandLabel: risk.current.band.name,
    topPillarLabel: topPillar?.label,
    prob10in3m,
    dominantScenarioLabel: dominantScenario?.shortLabel,
    dominantScenarioPct: dominantScenario?.probabilityPct,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Market-Risk Command Center"
        subtitle={`${populatedCount} of ${tiles.length} tracked indicators populated${
          initialMode === "DEMO"
            ? " from bundled DEMO fixtures."
            : initialHasFredKey
              ? " from live Yahoo, CBOE, Shiller, SSGA, and FRED API feeds."
              : " from live Yahoo, CBOE, Shiller, SSGA, and official FRED CSV feeds."
        }`}
        actions={
          <>
            {initialMode !== "DEMO" ? (
              <Button type="button" onClick={() => void handleSyncNow()} disabled={syncing}>
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{syncing ? "Syncing..." : "Sync Live Data"}</span>
              </Button>
            ) : null}
            <Link
              href="/risk"
              className="hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-[14px] font-medium transition-colors"
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              <span>Risk Breakdown</span>
            </Link>
            <Link
              href="/indicators"
              className="hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-[14px] font-medium transition-colors"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>All Indicators</span>
            </Link>
          </>
        }
        todaySummary={todaySummary}
      />

      {syncMessage ? (
        <div
          role="status"
          className="bg-card flex flex-wrap items-center justify-between gap-2 rounded-xl border px-5 py-3 text-[14px]"
        >
          <span>{syncMessage}</span>
          <Link href="/health" className="text-[14px] font-medium underline underline-offset-4">
            View Provider Health
          </Link>
        </div>
      ) : null}

      {/* Row 1: Primary Time-Series Chart + Hero Risk Gauge */}
      <section
        aria-label="Primary market chart and composite crash-risk gauge"
        className="grid items-start gap-6 lg:grid-cols-12"
      >
        <MarketTimeSeriesChart refreshSignal={chartRefresh} />

        <div className="min-w-0 lg:col-span-4">
          <RiskHeroGauge
            risk={risk}
            coreScore={calibration.currentCoreScore}
            newsOverlayEnabled={newsOverlayEnabled}
            onToggleNewsOverlay={(next) => void handleToggleOverlayPersist(next)}
          />
        </div>
      </section>

      {/* Experimental Quant Consensus Strip (SPEC 2.22: outside hero gauge, clearly experimental) */}
      {initialQuantConsensus ? (
        <section
          aria-label="Experimental Quant Consensus"
          data-testid="dashboard-quant-consensus-strip"
          className="bg-muted/25 border-border/80 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[14px]"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <FlaskConical className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
            <Badge variant="info">Experimental</Badge>
            <span className="text-foreground font-semibold">
              {initialQuantConsensus.stressCount} of {initialQuantConsensus.totalModels} models say
              Stress
            </span>
            <span className="text-muted-foreground tabular-nums">
              ({initialQuantConsensus.watchCount} Watch
              {initialQuantConsensus.experimentalScore10 !== null
                ? ` · Experimental score ${initialQuantConsensus.experimentalScore10.toFixed(1)} / 10`
                : ""}
              )
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge
              variant={initialQuantConsensus.promotedModelIds.length > 0 ? "success" : "outline"}
            >
              {initialQuantConsensus.promotedModelIds.length > 0
                ? `Promoted (${initialQuantConsensus.promotionAppliedPts >= 0 ? "+" : ""}${initialQuantConsensus.promotionAppliedPts.toFixed(2)} points, cap ±0.50)`
                : "Isolated from headline risk score"}
            </Badge>
            <Link
              href="/quant-lab"
              className="text-primary font-medium underline underline-offset-4 hover:opacity-85"
            >
              Open Quant Lab
            </Link>
            <Link
              href="/strategy-lab"
              className="text-primary font-medium underline underline-offset-4 hover:opacity-85"
            >
              Strategy Lab
            </Link>
          </div>
        </section>
      ) : null}

      {/* Three Calibrated Headline Probability Cards */}
      <ProbabilityCardsRow calibration={calibration} />

      {/* Near-Term 1-3M Scenario Strip + Early Warning Lights */}
      <NearTermStrip nearTerm={nearTerm} compact />

      {/* Row 2: What Changed Waterfall + 9 Risk Pillar Bars */}
      <section
        aria-label="Risk attribution waterfall and category pillar breakdown"
        className="grid items-start gap-6 lg:grid-cols-12"
      >
        <div className="min-w-0 lg:col-span-6">
          <WhatChangedWaterfall risk={risk} />
        </div>
        <div className="min-w-0 lg:col-span-6">
          <CategoryBarsCard
            categories={risk.current.categories}
            confluenceAdj={risk.current.confluenceAdj}
            reliefAdj={risk.current.reliefAdj}
          />
        </div>
      </section>

      {/* Row 3: Top 5 Risk Contributors + Closest Historical Analogs & Watchlist */}
      <section
        aria-label="Top risk contributors, calibrated probabilities status, and watchlist"
        className="grid items-start gap-6 lg:grid-cols-12"
      >
        <div className="min-w-0 lg:col-span-7">
          <TopContributorsCard indicators={risk.current.indicators} />
        </div>

        <div className="flex min-w-0 flex-col gap-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle>Closest Historical Analogs</CardTitle>
                <Link
                  href="/history"
                  className="text-muted-foreground hover:text-foreground shrink-0 text-[14px] underline underline-offset-4"
                >
                  Open History &amp; Analogs
                </Link>
              </div>
              <CardDescription>
                Top {analogs.analogCount} separated matches spaced at least{" "}
                {analogs.minSpacingTradingDays} trading days apart
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y">
              {analogs.topAnalogs.slice(0, 3).map((match) => (
                <div
                  key={match.date}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold tabular-nums">
                      {formatAsOf(match.date)}
                    </div>
                    <div className="text-muted-foreground text-[14px] tabular-nums">
                      {formatPercent(match.similarityPct, { decimals: 1 })} similarity
                    </div>
                  </div>
                  <div className="text-right text-[14px] tabular-nums">
                    <div className="font-medium">
                      6M return{" "}
                      {match.forwardReturns["6M"] !== null
                        ? formatPercent(match.forwardReturns["6M"], { decimals: 1, signed: true })
                        : "N/A"}
                    </div>
                    <div className="text-muted-foreground">
                      Max drawdown{" "}
                      {match.forwardMaxDrawdowns["6M"] !== null
                        ? formatPercent(-Math.abs(match.forwardMaxDrawdowns["6M"]), {
                            decimals: 1,
                          })
                        : "N/A"}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp
                    className="h-5 w-5 text-sky-600 dark:text-sky-400"
                    aria-hidden="true"
                  />
                  <span>Tracked Watchlist</span>
                </CardTitle>
                <Link
                  href="/settings"
                  className="text-muted-foreground hover:text-foreground shrink-0 text-[14px] underline underline-offset-4"
                >
                  Settings
                </Link>
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {watchlistPreview.map((symbol) => (
                <Badge key={symbol} variant="default" className="font-mono text-[13px]">
                  {symbol}
                </Badge>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Row 3B: Top 5 News Stories + Today's Daily Briefing */}
      <section
        aria-label="Top market-moving news stories and daily briefing"
        className="grid items-start gap-6 lg:grid-cols-12"
      >
        <div className="min-w-0 lg:col-span-7">
          <TopNewsCard stories={news.stories} overlay={news.overlay} />
        </div>
        <div className="min-w-0 lg:col-span-5">
          <DailyBriefingCard
            briefing={news.briefing}
            timezone={timezone}
            currentCompositeScore={risk.current.compositeScore}
            currentOverlayPts={news.overlay.cappedOverlayPts}
            compact
            onBriefingUpdated={(b) => setNews((prev) => ({ ...prev, briefing: b }))}
          />
        </div>
      </section>

      {/* Row 4: Key Market & Credit Pulse Grid */}
      <section aria-label="Live market pulse indicators" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[20px] leading-[1.25] font-semibold">
            <Activity className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Key Market, Credit &amp; Valuation Pulse</span>
          </h2>
          <Link
            href="/indicators"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-[14px] underline underline-offset-4"
          >
            <span>Explore all {tiles.length} indicators</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {pulseTiles.map((tile) => (
            <IndicatorTileCard key={tile.id} tile={tile} timezone={timezone} />
          ))}
        </div>
      </section>

      {/* Row 5: Secondary Status Row */}
      <section
        aria-label="Data pipeline and upcoming events"
        className="grid items-start gap-6 md:grid-cols-2"
      >
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <HeartPulse
                  className="h-5 w-5 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>Data Feeds &amp; Audit</span>
              </CardTitle>
              <div className="flex items-center gap-3 text-[14px]">
                <Link
                  href="/audit"
                  className="text-muted-foreground hover:text-foreground underline underline-offset-4"
                >
                  Data Audit
                </Link>
                <Link
                  href="/health"
                  className="text-muted-foreground hover:text-foreground underline underline-offset-4"
                >
                  Provider Health
                </Link>
              </div>
            </div>
            <CardDescription>
              Scheduler refreshes quotes every 3 minutes during US hours (1 hour outside), FRED
              every 2 hours weekdays, and CBOE/Shiller daily.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>Next 7 Days Events &amp; Alert Rules</span>
              </CardTitle>
              <Link
                href="/calendar"
                className="text-muted-foreground hover:text-foreground shrink-0 text-[14px] underline underline-offset-4"
              >
                Open Calendar
              </Link>
            </div>
            <div className="pt-1">
              <Badge variant={initialActiveAlertCount > 0 ? "warning" : "success"}>
                <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {initialActiveAlertCount} active alert{initialActiveAlertCount === 1 ? "" : "s"}
                </span>
              </Badge>
            </div>
            <CardDescription>
              {initialNext7DaysEvents.length > 0
                ? initialNext7DaysEvents
                    .slice(0, 3)
                    .map((ev) => `${formatAsOf(ev.eventDate)}: ${ev.title}`)
                    .join(" · ")
                : "No major macro FOMC releases or tracked earnings scheduled in the next 7 days."}
            </CardDescription>
          </CardHeader>
        </Card>
      </section>
    </div>
  );
}
