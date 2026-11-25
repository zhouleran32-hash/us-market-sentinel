"use client";

import * as React from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  Flame,
  Minus,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { DailyBriefingCard } from "@/components/news/DailyBriefingCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RISK_CATEGORY_METAS } from "@/config/indicators";
import { EVENT_TYPE_LABELS, NEWS_EVENT_TYPES, type NewsEngineSettings } from "@/config/news";
import type { AppOperatingMode } from "@/lib/mode";
import type { NewsDashboardPayload, ScoredNewsStoryView } from "@/lib/news/types";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

function DirectionChip({ direction }: { direction: number }) {
  if (direction < 0) {
    return (
      <Badge variant="danger" className="gap-1">
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        <span>Risk Up ({direction})</span>
      </Badge>
    );
  }
  if (direction > 0) {
    return (
      <Badge variant="success" className="gap-1">
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
        <span>Risk Down (+{direction})</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1">
      <Minus className="h-3 w-3" aria-hidden="true" />
      <span>Neutral (0)</span>
    </Badge>
  );
}

export function NewsClient({
  initialPayload,
  initialSettings,
  initialMode,
  timezone,
}: {
  initialPayload: NewsDashboardPayload;
  initialSettings: NewsEngineSettings;
  initialMode: AppOperatingMode;
  timezone: DisplayTimezone;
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
          ? "News overlay enabled (capped within ±0.75)."
          : "News overlay turned off — risk score reflects pure quantitative data only."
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

  return (
    <div className="space-y-6">
      {/* Page Title & Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">News Intelligence</h1>
            <Badge variant={initialMode === "DEMO" ? "warning" : "success"}>
              {initialMode === "DEMO" ? "DEMO DATA" : "LIVE FEED"}
            </Badge>
            <Badge variant="outline" className="text-xs">
              {payload.overlay.classifierModeSummary}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Official Fed/BLS/BEA/SEC feeds + news wires, clustered with corroboration weights,
            prompt-injection guards, bounded overlay (±0.75 cap), and 7D vs 30D narrative Z-scores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={overlayEnabled}
            disabled={toggling}
            onClick={() => void handleToggleOverlay()}
            data-testid="news-overlay-toggle"
            className="bg-card hover:bg-muted inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors"
          >
            <ShieldAlert className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Overlay: {overlayEnabled ? "ON" : "OFF (Quant Only)"}</span>
          </button>

          <Button
            type="button"
            onClick={() => void handleSyncNews()}
            disabled={syncing}
            data-testid="sync-news-btn"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{syncing ? "Syncing News..." : "Sync News Now"}</span>
          </Button>
        </div>
      </div>

      {statusNotice ? (
        <div
          role="status"
          className="border-primary/40 bg-primary/10 rounded-lg border px-3.5 py-2 text-xs font-medium"
        >
          {statusNotice}
        </div>
      ) : null}

      {/* Top Row: Bounded Overlay Audit + Narrative Z-Score Tracker */}
      <section className="grid gap-4 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-5" data-testid="news-overlay-card">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Bounded News Overlay</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Hard safety limits: ±0.25 max/story · ±0.75 max composite · ±1.50 max/category
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="bg-muted/30 grid grid-cols-3 gap-2 rounded-lg border p-3 text-center font-mono tabular-nums">
              <div>
                <div className="text-muted-foreground text-[10px]">Active Overlay</div>
                <div
                  data-testid="news-overlay-pts"
                  className={`text-xl font-bold ${
                    payload.overlay.cappedOverlayPts > 0
                      ? "text-rose-400"
                      : payload.overlay.cappedOverlayPts < 0
                        ? "text-emerald-400"
                        : "text-foreground"
                  }`}
                >
                  {payload.overlay.cappedOverlayPts >= 0 ? "+" : ""}
                  {payload.overlay.cappedOverlayPts.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[10px]">Uncapped Sum</div>
                <div className="text-base font-semibold">
                  {payload.overlay.rawOverlayPts >= 0 ? "+" : ""}
                  {payload.overlay.rawOverlayPts.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[10px]">Stories Scored</div>
                <div className="text-base font-semibold">{payload.overlay.activeStoryCount}</div>
              </div>
            </div>

            <div>
              <div className="text-muted-foreground mb-1.5 text-[11px] font-medium">
                Per-Category News Nudges (capped ±1.50 pts)
              </div>
              {activeCategoryAdjustments.length === 0 ? (
                <div className="text-muted-foreground rounded border px-2.5 py-2 text-[11px]">
                  {overlayEnabled
                    ? "No material category nudges active."
                    : "News overlay disabled — all category adjustments are 0.00."}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {activeCategoryAdjustments.map((m) => {
                    const v = payload.overlay.categoryAdjustments[m.id] ?? 0;
                    return (
                      <Badge
                        key={m.id}
                        variant={v > 0 ? "warning" : "info"}
                        className="font-mono text-[11px] tabular-nums"
                      >
                        {m.label}: {v >= 0 ? "+" : ""}
                        {v.toFixed(2)}
                      </Badge>
                    );
                  })}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 lg:col-span-7" data-testid="narrative-tracker-card">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Narrative Tracker (7-Day vs 30-Day Z-Scores)</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Tracks recurring story themes; sustaining z &gt; 2.0 for 3+ days automatically boosts
              the matching risk pillar.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground border-b">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium">Theme</th>
                    <th className="py-1.5 pr-2 text-right font-medium">7D/day</th>
                    <th className="py-1.5 pr-2 text-right font-medium">30D/day</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Z-Score</th>
                    <th className="py-1.5 text-right font-medium">Pillar Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono tabular-nums">
                  {payload.narratives.slice(0, 7).map((n) => (
                    <tr key={n.eventType}>
                      <td className="py-1.5 pr-2 font-sans font-medium">{n.label}</td>
                      <td className="py-1.5 pr-2 text-right">{n.avg7dPerDay.toFixed(2)}</td>
                      <td className="text-muted-foreground py-1.5 pr-2 text-right">
                        {n.avg30dPerDay.toFixed(2)}
                      </td>
                      <td
                        className={`py-1.5 pr-2 text-right font-semibold ${
                          n.zScore > 2 ? "text-amber-400" : ""
                        }`}
                      >
                        {n.zScore.toFixed(2)}
                      </td>
                      <td className="py-1.5 text-right font-sans">
                        {n.isEscalated3Days ? (
                          <Badge variant="danger" className="gap-1 px-1.5 py-0 text-[10px]">
                            <Flame className="h-3 w-3" aria-hidden="true" />
                            <span>
                              Escalated ({n.consecutiveElevatedDays}d) +
                              {n.categoryBoostPts.toFixed(2)} {n.mappedCategoryId}
                            </span>
                          </Badge>
                        ) : n.isRising ? (
                          <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                            Rising ({n.consecutiveElevatedDays}d)
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">Normal</span>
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
      <DailyBriefingCard briefing={payload.briefing} timezone={timezone} />

      {/* Filters + Full Story Feed */}
      <section className="space-y-4">
        <div className="bg-card grid gap-3 rounded-xl border p-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 h-4 w-4"
              aria-hidden="true"
            />
            <Input
              aria-label="Search news headlines"
              placeholder="Search headline, snippet, source, ticker..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 text-xs"
            />
          </div>

          <select
            aria-label="Filter by theme"
            value={themeFilter}
            onChange={(e) => setThemeFilter(e.target.value)}
            className="bg-background rounded-md border px-2.5 py-2 text-xs"
          >
            <option value="ALL">All Themes ({payload.stories.length})</option>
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
            className="bg-background rounded-md border px-2.5 py-2 text-xs"
          >
            <option value="ALL">All Directions</option>
            <option value="risk_up">Risk Up (Bearish)</option>
            <option value="risk_down">Risk Down (Bullish)</option>
            <option value="neutral">Neutral</option>
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Filter by ticker"
              value={tickerFilter}
              onChange={(e) => setTickerFilter(e.target.value)}
              className="bg-background w-1/2 rounded-md border px-2 py-2 text-xs"
            >
              <option value="ALL">All Tickers</option>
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
              className="bg-background w-1/2 rounded-md border px-2 py-2 text-xs"
            >
              <option value={1}>Last 24h</option>
              <option value={3}>Last 3d</option>
              <option value={7}>Last 7d</option>
              <option value={30}>Last 30d</option>
            </select>
          </div>
        </div>

        <div className="space-y-3">
          {filteredStories.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground p-6 text-center text-sm">
                No stories match the current filters.
              </CardContent>
            </Card>
          ) : (
            filteredStories.map((st) => (
              <Card key={st.id} data-testid={`news-story-${st.id}`}>
                <CardContent className="space-y-2.5 p-4 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <DirectionChip direction={st.directionForEquities} />
                      <Badge variant="info">{st.eventLabel}</Badge>
                      <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                        Sev {st.severity}/5
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                        Conf {Math.round(st.confidence * 100)}%
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        Horizon: {st.timeHorizon}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {st.corroborationCount} source{st.corroborationCount === 1 ? "" : "s"} (wt{" "}
                        {st.sourceWeight.toFixed(2)}x)
                      </Badge>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-semibold ${
                          st.compositeContributionPts > 0
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                            : st.compositeContributionPts < 0
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                              : "text-muted-foreground"
                        }`}
                      >
                        How this moved score: {st.compositeContributionPts >= 0 ? "+" : ""}
                        {st.compositeContributionPts.toFixed(3)} pts
                      </span>
                    </div>
                  </div>

                  <div>
                    <a
                      href={st.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-foreground hover:text-primary inline-flex max-w-full flex-wrap items-center gap-1.5 text-sm font-semibold break-words hover:underline"
                    >
                      <Newspaper className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                      <span className="break-words">{st.headline}</span>
                      <ExternalLink
                        className="h-3.5 w-3.5 shrink-0 opacity-60"
                        aria-hidden="true"
                      />
                    </a>
                    <div className="text-muted-foreground mt-0.5 font-mono text-[11px] break-words">
                      {st.sourceName} · {formatDisplayTime(st.publishedAtUtc, timezone, true)}
                      {st.corroborationCount > 1
                        ? ` · Also covered by: ${st.corroboratingSources
                            .map((c) => c.sourceName)
                            .filter((n) => n !== st.sourceName)
                            .join(", ")}`
                        : ""}
                    </div>
                  </div>

                  <p className="text-muted-foreground leading-relaxed">{st.snippet}</p>
                  <p className="text-foreground bg-muted/25 rounded border px-2.5 py-1.5 font-medium">
                    Why it matters: {st.oneSentenceWhy}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {st.categoriesTouched.map((c) => (
                      <Badge key={c} variant="outline" className="text-[10px] capitalize">
                        Pillar: {c}
                      </Badge>
                    ))}
                    {st.affectedTickers.map((t) => (
                      <Badge key={t} variant="default" className="font-mono text-[10px]">
                        {t}
                      </Badge>
                    ))}
                    {st.keyNumbers.map((kn, i) => (
                      <Badge
                        key={`${kn.value}-${i}`}
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {kn.value} {kn.unit !== "num" ? kn.unit : ""}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
