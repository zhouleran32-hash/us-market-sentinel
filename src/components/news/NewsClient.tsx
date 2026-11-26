"use client";

import * as React from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Flame,
  Minus,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { DailyBriefingCard } from "@/components/news/DailyBriefingCard";
import { DetailsToggle, InfoTooltip } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RISK_CATEGORY_METAS } from "@/config/indicators";
import { EVENT_TYPE_LABELS, NEWS_EVENT_TYPES, type NewsEngineSettings } from "@/config/news";
import {
  formatAsOf,
  formatCount,
  formatNumber,
  formatPercent,
  formatScore,
  formatScorePoints,
} from "@/lib/format";
import type { AppOperatingMode } from "@/lib/mode";
import type { NewsDashboardPayload, ScoredNewsStoryView } from "@/lib/news/types";
import { summarizeNewsPage } from "@/lib/summary/page-summaries";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

const PILLAR_LABEL_MAP = new Map(RISK_CATEGORY_METAS.map((m) => [m.id as string, m.label]));

function pillarLabel(id: string): string {
  return PILLAR_LABEL_MAP.get(id) ?? id;
}

function DirectionChip({ direction }: { direction: number }) {
  if (direction < 0) {
    return (
      <Badge variant="danger" className="gap-1">
        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Higher risk</span>
      </Badge>
    );
  }
  if (direction > 0) {
    return (
      <Badge variant="success" className="gap-1">
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Lower risk</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1">
      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Neutral</span>
    </Badge>
  );
}

export function NewsClient({
  initialPayload,
  initialSettings,
  initialMode,
  timezone,
  currentCompositeScore,
}: {
  initialPayload: NewsDashboardPayload;
  initialSettings: NewsEngineSettings;
  initialMode: AppOperatingMode;
  timezone: DisplayTimezone;
  currentCompositeScore?: number;
}) {
  const [payload, setPayload] = React.useState<NewsDashboardPayload>(initialPayload);
  const [overlayEnabled, setOverlayEnabled] = React.useState<boolean>(
    initialSettings.overlayEnabled
  );
  const [syncing, setSyncing] = React.useState(false);
  const [toggling, setToggling] = React.useState(false);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  const [query, setQuery] = React.useState("");
  const [themeFilter, setThemeFilter] = React.useState("ALL");
  const [tickerFilter, setTickerFilter] = React.useState("ALL");
  const [directionFilter, setDirectionFilter] = React.useState("ALL");
  const [daysWindow, setDaysWindow] = React.useState<number>(30);

  const allTickers = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of payload.stories) {
      for (const t of s.affectedTickers) set.add(t);
    }
    return Array.from(set).sort();
  }, [payload.stories]);

  const filteredStories: ScoredNewsStoryView[] = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const refMs = Date.parse(payload.generatedAtUtc) || Date.parse(payload.overlay.asOfUtc) || 0;
    const cutoff = refMs > 0 ? refMs - daysWindow * 86_400_000 : 0;
    return payload.stories.filter((s) => {
      if (themeFilter !== "ALL" && s.eventType !== themeFilter) return false;
      if (tickerFilter !== "ALL" && !s.affectedTickers.includes(tickerFilter)) return false;
      if (directionFilter === "risk_up" && s.directionForEquities >= 0) return false;
      if (directionFilter === "risk_down" && s.directionForEquities <= 0) return false;
      if (directionFilter === "neutral" && s.directionForEquities !== 0) return false;
      if (cutoff > 0 && Date.parse(s.publishedAtUtc) < cutoff) return false;
      if (q) {
        const hay =
          `${s.headline} ${s.snippet} ${s.sourceName} ${s.affectedTickers.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    payload.stories,
    payload.generatedAtUtc,
    payload.overlay.asOfUtc,
    query,
    themeFilter,
    tickerFilter,
    directionFilter,
    daysWindow,
  ]);

  async function handleSyncNews() {
    setSyncing(true);
    setStatusNotice(null);
    try {
      const res = await fetch("/api/news/sync", { method: "POST" });
      if (!res.ok) throw new Error(`Sync HTTP ${res.status}`);
      const json = (await res.json()) as {
        fetchedCount: number;
        dedupedCount: number;
        newlyClassifiedCount: number;
        payload: NewsDashboardPayload;
      };
      setPayload(json.payload);
      setStatusNotice(
        `News synced: ${json.fetchedCount} raw headlines deduplicated to ${json.dedupedCount} stories (${json.newlyClassifiedCount} newly classified).`
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : "News sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleOverlay() {
    setToggling(true);
    setStatusNotice(null);
    const nextEnabled = !overlayEnabled;
    try {
      const res = await fetch("/api/settings/news", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overlayEnabled: nextEnabled }),
      });
      if (!res.ok) throw new Error(`Toggle HTTP ${res.status}`);
      const json = (await res.json()) as {
        settings: NewsEngineSettings;
        news: NewsDashboardPayload;
      };
      setOverlayEnabled(json.settings.overlayEnabled);
      setPayload(json.news);
      setStatusNotice(
        json.settings.overlayEnabled
          ? "News adjustment enabled (capped within ±0.75 points)."
          : "News adjustment turned off — headline risk score reflects market indicators only."
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : "Failed to toggle overlay.");
    } finally {
      setToggling(false);
    }
  }

  const activeCategoryAdjustments = RISK_CATEGORY_METAS.filter(
    (m) => Math.abs(payload.overlay.categoryAdjustments[m.id] ?? 0) >= 0.01
  );
  const escalatedCount = payload.narratives.filter((n) => n.isEscalated3Days).length;

  const pageSummary = summarizeNewsPage({
    overlayPts: payload.overlay.cappedOverlayPts,
    storiesCount: payload.overlay.activeStoryCount,
    escalatedCount,
  });

  const activeOverlayFormatted =
    payload.overlay.cappedOverlayPts === 0
      ? "+0.00"
      : formatScore(payload.overlay.cappedOverlayPts, { decimals: 2, signed: true });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="News Intelligence"
        subtitle="Official Federal Reserve, BLS, BEA, and SEC releases plus wire stories scored for market impact with hard safety limits."
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant={initialMode === "DEMO" ? "warning" : "success"}>
              {initialMode === "DEMO" ? "Demo data" : "Live feed"}
            </Badge>
            <Badge variant="outline">{payload.overlay.classifierModeSummary}</Badge>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={overlayEnabled}
              disabled={toggling}
              onClick={() => void handleToggleOverlay()}
              data-testid="news-overlay-toggle"
              className="bg-card hover:bg-muted inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors"
            >
              <ShieldAlert
                className="h-4 w-4 text-amber-700 dark:text-amber-300"
                aria-hidden="true"
              />
              <span>Include news: {overlayEnabled ? "On" : "Off"}</span>
            </button>

            <Button
              type="button"
              onClick={() => void handleSyncNews()}
              disabled={syncing}
              data-testid="sync-news-btn"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{syncing ? "Syncing news..." : "Sync news now"}</span>
            </Button>
          </div>
        }
      />

      {statusNotice ? (
        <div
          role="status"
          className="border-primary/40 bg-primary/10 text-foreground rounded-lg border px-4 py-2.5 text-sm font-medium"
        >
          {statusNotice}
        </div>
      ) : null}

      {/* Top Row: Bounded Overlay Audit + Narrative Surge Tracker */}
      <section className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-5" data-testid="news-overlay-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Activity className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Bounded News Adjustment</span>
            </CardTitle>
            <CardDescription className="text-sm">
              Capped at ±0.25 points per story, ±0.75 points total on the risk score, and ±1.50
              points per pillar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="bg-muted/30 grid grid-cols-2 gap-3 rounded-lg border p-3.5 tabular-nums">
              <div>
                <div className="text-muted-foreground text-xs">Active news adjustment</div>
                <div
                  data-testid="news-overlay-pts"
                  className={`mt-0.5 text-2xl font-bold ${
                    payload.overlay.cappedOverlayPts > 0
                      ? "text-red-700 dark:text-red-300"
                      : payload.overlay.cappedOverlayPts < 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-foreground"
                  }`}
                >
                  {activeOverlayFormatted} points
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Uncapped story sum</div>
                <div className="mt-0.5 text-2xl font-semibold">
                  {formatScorePoints(payload.overlay.rawOverlayPts, { signed: true })}
                </div>
              </div>
            </div>

            <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                {formatCount(payload.overlay.activeStoryCount, "active story", "active stories")}{" "}
                scored
              </span>
              <span>As of {formatDisplayTime(payload.overlay.asOfUtc, timezone)}</span>
            </div>

            <div>
              <div className="text-foreground mb-2 text-sm font-medium">Per-pillar news nudges</div>
              {activeCategoryAdjustments.length === 0 ? (
                <div className="text-muted-foreground rounded-lg border px-3 py-2.5 text-sm">
                  {overlayEnabled
                    ? "No material pillar nudges active."
                    : "News adjustment disabled — all pillar nudges are 0.00 points."}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {activeCategoryAdjustments.map((m) => {
                      const v = payload.overlay.categoryAdjustments[m.id] ?? 0;
                      return (
                        <Badge
                          key={m.id}
                          variant={v > 0 ? "warning" : "info"}
                          className="tabular-nums"
                        >
                          {m.label}: {formatScorePoints(v, { signed: true })}
                        </Badge>
                      );
                    })}
                  </div>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Why pillar nudges differ from the active adjustment: individual pillars reflect
                    un-capped theme pressure up to ±1.50 points each, while the headline composite
                    adjustment is strictly capped at ±0.75 points across all stories.
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 lg:col-span-7" data-testid="narrative-tracker-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <TrendingUp className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Narrative Surge Tracker (7-Day vs 30-Day)</span>
            </CardTitle>
            <CardDescription className="text-sm">
              Compares past 7 days against the 30-day baseline; a surge z-score above 2.0 for 3
              straight days adds a pillar bump.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="py-2 pr-3 font-medium">News theme</th>
                    <th className="py-2 pr-3 text-right font-medium">7-day per day</th>
                    <th className="py-2 pr-3 text-right font-medium">30-day per day</th>
                    <th className="py-2 pr-3 text-right font-medium">
                      <span className="inline-flex items-center justify-end gap-1">
                        <span>Surge index (z)</span>
                        <InfoTooltip
                          ariaLabel="How the narrative surge index works"
                          text="Measures 7-day story pace relative to the 30-day daily average. Low baseline chatter produces large positive values when several matching stories appear at once."
                        />
                      </span>
                    </th>
                    <th className="py-2 text-right font-medium">Pillar status</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {payload.narratives.slice(0, 7).map((n) => (
                    <tr key={n.eventType}>
                      <td className="py-2.5 pr-3 font-medium">{n.label}</td>
                      <td className="py-2.5 pr-3 text-right">
                        {formatNumber(n.avg7dPerDay, { decimals: 2 })}
                      </td>
                      <td className="text-muted-foreground py-2.5 pr-3 text-right">
                        {formatNumber(n.avg30dPerDay, { decimals: 2 })}
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-semibold ${
                          n.zScore > 2 ? "text-amber-800 dark:text-amber-300" : ""
                        }`}
                      >
                        {formatNumber(n.zScore, { decimals: 2 })}
                      </td>
                      <td className="py-2.5 text-right">
                        {n.isEscalated3Days ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <Badge variant="danger" className="gap-1">
                              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                Escalated ({formatCount(n.consecutiveElevatedDays, "day")}) ·{" "}
                                {formatScorePoints(n.categoryBoostPts, { signed: true })}
                              </span>
                            </Badge>
                            <span className="text-muted-foreground text-xs">
                              {pillarLabel(n.mappedCategoryId)}
                            </span>
                          </div>
                        ) : n.isRising ? (
                          <Badge variant="warning">
                            Rising ({formatCount(n.consecutiveElevatedDays, "day")})
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs">Normal pace</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Saved Daily Briefing */}
      <DailyBriefingCard
        briefing={payload.briefing}
        timezone={timezone}
        currentCompositeScore={currentCompositeScore}
        currentOverlayPts={payload.overlay.cappedOverlayPts}
      />

      {/* Filters + Full Story Feed */}
      <section className="space-y-4">
        <div className="bg-card grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-2.5 left-3 h-4 w-4"
              aria-hidden="true"
            />
            <Input
              aria-label="Search news headlines"
              placeholder="Search headline, snippet, source, ticker..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9 text-sm"
            />
          </div>

          <select
            aria-label="Filter by theme"
            value={themeFilter}
            onChange={(e) => setThemeFilter(e.target.value)}
            className="bg-background rounded-md border px-3 py-2 text-sm"
          >
            <option value="ALL">All themes ({payload.stories.length})</option>
            {NEWS_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by direction"
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value)}
            className="bg-background rounded-md border px-3 py-2 text-sm"
          >
            <option value="ALL">All risk directions</option>
            <option value="risk_up">Higher risk</option>
            <option value="risk_down">Lower risk</option>
            <option value="neutral">Neutral</option>
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Filter by ticker"
              value={tickerFilter}
              onChange={(e) => setTickerFilter(e.target.value)}
              className="bg-background w-1/2 rounded-md border px-2.5 py-2 text-sm"
            >
              <option value="ALL">All tickers</option>
              {allTickers.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by date range"
              value={daysWindow}
              onChange={(e) => setDaysWindow(Number(e.target.value))}
              className="bg-background w-1/2 rounded-md border px-2.5 py-2 text-sm"
            >
              <option value={1}>Last 24h</option>
              <option value={3}>Last 3 days</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
        </div>

        <div className="space-y-4">
          {filteredStories.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground p-6 text-center text-sm">
                No stories match the current filters.
              </CardContent>
            </Card>
          ) : (
            filteredStories.map((st) => (
              <Card key={st.id} data-testid={`news-story-${st.id}`} className="min-w-0">
                <CardContent className="space-y-3 p-5 text-sm">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <a
                        href={st.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-foreground hover:text-primary inline-flex max-w-full flex-wrap items-center gap-1.5 text-base font-semibold break-words hover:underline"
                      >
                        <Newspaper className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                        <span className="break-words">{st.headline}</span>
                        <ExternalLink
                          className="h-3.5 w-3.5 shrink-0 opacity-60"
                          aria-hidden="true"
                        />
                      </a>
                      <div className="text-muted-foreground mt-1 text-xs">
                        {st.sourceName} · Data as of{" "}
                        {formatDisplayTime(st.publishedAtUtc, timezone)}
                        {st.corroborationCount > 1
                          ? ` · Also covered by ${st.corroboratingSources
                              .map((c) => c.sourceName)
                              .filter((n) => n !== st.sourceName)
                              .join(", ")}`
                          : ""}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums ${
                        st.compositeContributionPts > 0
                          ? "border-red-600/35 bg-red-500/10 text-red-700 dark:text-red-300"
                          : st.compositeContributionPts < 0
                            ? "border-emerald-600/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "text-muted-foreground"
                      }`}
                    >
                      How this moved score:{" "}
                      {st.compositeContributionPts === 0
                        ? "0.000"
                        : formatNumber(st.compositeContributionPts, {
                            decimals: 3,
                            signed: true,
                          })}{" "}
                      points
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <DirectionChip direction={st.directionForEquities} />
                    <Badge variant="info">{st.eventLabel}</Badge>
                    {st.affectedTickers.map((t) => (
                      <Badge key={t} variant="outline" className="font-mono">
                        {t}
                      </Badge>
                    ))}
                  </div>

                  <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                    {st.snippet}
                  </p>
                  <p className="text-foreground bg-muted/25 rounded-lg border px-3 py-2 leading-relaxed font-medium">
                    Why it matters: {st.oneSentenceWhy}
                  </p>

                  <DetailsToggle label="Story scoring breakdown">
                    <div className="bg-muted/20 flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs">
                      <Badge variant="outline" className="tabular-nums">
                        Severity {st.severity} of 5
                      </Badge>
                      <Badge variant="outline" className="tabular-nums">
                        Confidence {formatPercent(st.confidence * 100, { decimals: 0 })}
                      </Badge>
                      <Badge variant="outline">Time horizon: {st.timeHorizon}</Badge>
                      <Badge variant="outline" className="tabular-nums">
                        {formatCount(st.corroborationCount, "source")} (source weight{" "}
                        {formatNumber(st.sourceWeight, { decimals: 2 })}×)
                      </Badge>
                      {st.categoriesTouched.map((c) => (
                        <Badge key={c} variant="outline">
                          Pillar: {pillarLabel(c)}
                        </Badge>
                      ))}
                      {st.keyNumbers.map((kn, i) => (
                        <Badge key={`${kn.value}-${i}`} variant="outline" className="tabular-nums">
                          {kn.value} {kn.unit !== "num" ? kn.unit : ""}
                        </Badge>
                      ))}
                      <span className="text-muted-foreground">
                        Stored date: {formatAsOf(st.publishedAtUtc.slice(0, 10))}
                      </span>
                    </div>
                  </DetailsToggle>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
