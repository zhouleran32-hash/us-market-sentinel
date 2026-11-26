"use client";

import * as React from "react";
import { AlertTriangle, Check, Edit3, GitCompare, Save, Search, X } from "lucide-react";
import { AnalogsRebasedChart } from "@/components/charts/AnalogsRebasedChart";
import { LongHistorySpxChart } from "@/components/charts/LongHistorySpxChart";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  formatAsOf,
  formatCount,
  formatIndicatorValue,
  formatPercent,
  formatRatio,
  formatScore,
} from "@/lib/format";
import type { EpisodeWithComparison, Phase3CachedBundle } from "@/lib/risk/history-cache";
import { summarizeHistoryPage } from "@/lib/summary/page-summaries";

interface HistoryClientProps {
  mode: "DEMO" | "LIVE";
  bundle: Phase3CachedBundle;
  initialEpisodes: EpisodeWithComparison[];
  spxLongHistory: Array<{ time: string; value: number }>;
}

function StatusChip({
  status,
}: {
  status: "more_stretched" | "similar" | "less_stretched" | "unavailable";
}) {
  switch (status) {
    case "more_stretched":
      return <Badge variant="danger">More stretched</Badge>;
    case "similar":
      return <Badge variant="warning">Similar</Badge>;
    case "less_stretched":
      return <Badge variant="success">Less stretched</Badge>;
    default:
      return <Badge variant="outline">Unavailable at peak</Badge>;
  }
}

export function HistoryClient({
  mode,
  bundle,
  initialEpisodes,
  spxLongHistory,
}: HistoryClientProps) {
  const [episodes, setEpisodes] = React.useState<EpisodeWithComparison[]>(initialEpisodes);
  const [selectedEpId, setSelectedEpId] = React.useState<string>(
    () =>
      initialEpisodes.find((e) => e.peakDate.startsWith("2000"))?.id ?? initialEpisodes[0]?.id ?? ""
  );
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draftNote, setDraftNote] = React.useState<string>("");
  const [savingNote, setSavingNote] = React.useState(false);
  const [noteStatus, setNoteStatus] = React.useState<string | null>(null);
  const [filterText, setFilterText] = React.useState("");
  const [showAllAnalogs, setShowAllAnalogs] = React.useState(false);

  const selectedEp = episodes.find((e) => e.id === selectedEpId) ?? episodes[0];

  const filteredEpisodes = episodes.filter((ep) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      ep.label.toLowerCase().includes(q) ||
      ep.peakDate.includes(q) ||
      ep.troughDate.includes(q) ||
      ep.causeNote.toLowerCase().includes(q)
    );
  });

  function beginEdit(ep: EpisodeWithComparison) {
    setEditingId(ep.id);
    setDraftNote(ep.causeNote);
    setNoteStatus(null);
  }

  async function saveNote(epId: string) {
    setSavingNote(true);
    setNoteStatus(null);
    try {
      const res = await fetch(`/api/history/episodes/${encodeURIComponent(epId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ causeNote: draftNote }),
      });
      const json = (await res.json()) as { ok?: boolean; causeNote?: string; error?: string };
      if (!res.ok || !json.ok || !json.causeNote) {
        setNoteStatus(json.error ?? "Could not save note.");
        return;
      }
      setEpisodes((prev) =>
        prev.map((ep) =>
          ep.id === epId ? { ...ep, causeNote: json.causeNote!, isNoteEdited: true } : ep
        )
      );
      setEditingId(null);
      setNoteStatus("Saved custom episode note.");
    } finally {
      setSavingNote(false);
    }
  }

  const { analogs } = bundle;
  const topAnalog = analogs.topAnalogs[0];
  const stats6m = analogs.forwardStats.find((s) => s.horizonLabel === "6M");
  const pageSummary = summarizeHistoryPage({
    episodeCount: episodes.length,
    topMatchDate: topAnalog ? formatAsOf(topAnalog.date) : undefined,
    topMatchSimilarityPct: topAnalog?.similarityPct,
    medianMaxDd6m: stats6m?.medianMaxDrawdownPct ?? undefined,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="History, Crash Episodes & Analogs"
        subtitle={`${formatCount(episodes.length, "crash episode")} automatically detected since 1871, peak-similarity comparisons, and non-overlapping expanding-window historical analogs.`}
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant={mode === "DEMO" ? "warning" : "success"}>
              {mode === "DEMO" ? "Demo data" : "Live snapshot"}
            </Badge>
            <Badge variant="info">
              No-look-ahead expanding history · Minimum {analogs.minSpacingTradingDays} trading days
              apart
            </Badge>
          </>
        }
      />

      {/* Section 1: Historical Analog Engine Summary & Rebased Forward Paths */}
      <section aria-label="Historical analog distribution and forward paths" className="space-y-6">
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">
              Historical Analog Distribution (Top {analogs.analogCount} Separated Dates)
            </CardTitle>
            <CardDescription className="prose-measure text-sm leading-relaxed">
              {analogs.summaryNarrative}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Horizon</th>
                    <th className="px-3 py-2.5 text-right font-medium">Sample size</th>
                    <th className="px-3 py-2.5 text-right font-medium">Median return</th>
                    <th className="px-3 py-2.5 text-right font-medium">25th–75th percentile</th>
                    <th className="px-3 py-2.5 text-right font-medium">10th–90th percentile</th>
                    <th className="px-3 py-2.5 text-right font-medium">Share negative</th>
                    <th className="px-3 py-2.5 text-right font-medium">Median max drop</th>
                    <th className="px-3 py-2.5 text-right font-medium">Worst drop</th>
                    <th className="px-3 py-2.5 text-right font-medium">Odds (≥10% / ≥20% drop)</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {analogs.forwardStats.map((st) => (
                    <tr key={st.horizonLabel} className="hover:bg-muted/20">
                      <td className="px-3 py-2.5 font-semibold">{st.horizonLabel}</td>
                      <td className="px-3 py-2.5 text-right">{st.count}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {st.medianReturnPct !== null
                          ? formatPercent(st.medianReturnPct, { decimals: 1, signed: true })
                          : "—"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2.5 text-right">
                        {st.p25ReturnPct !== null && st.p75ReturnPct !== null
                          ? `${formatPercent(st.p25ReturnPct, { decimals: 1, signed: true })} to ${formatPercent(st.p75ReturnPct, { decimals: 1, signed: true })}`
                          : "—"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2.5 text-right">
                        {st.p10ReturnPct !== null && st.p90ReturnPct !== null
                          ? `${formatPercent(st.p10ReturnPct, { decimals: 1, signed: true })} to ${formatPercent(st.p90ReturnPct, { decimals: 1, signed: true })}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {st.negativeReturnSharePct !== null
                          ? formatPercent(st.negativeReturnSharePct, { decimals: 0 })
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-amber-800 dark:text-amber-300">
                        {st.medianMaxDrawdownPct !== null
                          ? formatPercent(-Math.abs(st.medianMaxDrawdownPct), {
                              decimals: 1,
                              signed: true,
                            })
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-red-700 dark:text-red-300">
                        {st.worstMaxDrawdownPct !== null
                          ? formatPercent(-Math.abs(st.worstMaxDrawdownPct), {
                              decimals: 1,
                              signed: true,
                            })
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatPercent(st.shareDrop10Pct ?? 0, { decimals: 0 })} /{" "}
                        {formatPercent(st.shareDrop20Pct ?? 0, { decimals: 0 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">
                Charted below are the top 5 forward paths; all {analogs.allAnalogs.length} matches
                are listed in the table.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllAnalogs((s) => !s)}
              >
                {showAllAnalogs
                  ? "Hide top 20 table"
                  : `Inspect all ${analogs.allAnalogs.length} analogs`}
              </Button>
            </div>

            {showAllAnalogs ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                  <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Rank</th>
                      <th className="px-3 py-2.5 font-medium">Date</th>
                      <th className="px-3 py-2.5 text-right font-medium">Similarity</th>
                      <th className="px-3 py-2.5 font-medium">Closest indicators</th>
                      <th className="px-3 py-2.5 font-medium">Biggest differences</th>
                      <th className="px-3 py-2.5 text-right font-medium">
                        3-month return / max drop
                      </th>
                      <th className="px-3 py-2.5 text-right font-medium">
                        12-month return / max drop
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {analogs.allAnalogs.map((a) => (
                      <tr key={a.date} className="hover:bg-muted/20">
                        <td className="px-3 py-2 tabular-nums">{a.rank}</td>
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {formatAsOf(a.date)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatPercent(a.similarityPct, { decimals: 1 })}
                        </td>
                        <td className="text-muted-foreground px-3 py-2 text-xs">
                          {a.closestMatches.join("; ")}
                        </td>
                        <td className="text-muted-foreground px-3 py-2 text-xs">
                          {a.biggestDifferences.join("; ")}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {a.forwardReturns["3M"] != null
                            ? formatPercent(a.forwardReturns["3M"], { decimals: 1, signed: true })
                            : "—"}{" "}
                          /{" "}
                          {a.forwardMaxDrawdowns["3M"] != null
                            ? formatPercent(-Math.abs(a.forwardMaxDrawdowns["3M"]), {
                                decimals: 1,
                                signed: true,
                              })
                            : "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {a.forwardReturns["12M"] != null
                            ? formatPercent(a.forwardReturns["12M"], { decimals: 1, signed: true })
                            : "—"}{" "}
                          /{" "}
                          {a.forwardMaxDrawdowns["12M"] != null
                            ? formatPercent(-Math.abs(a.forwardMaxDrawdowns["12M"]), {
                                decimals: 1,
                                signed: true,
                              })
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <AnalogsRebasedChart topAnalogs={analogs.topAnalogs} />
      </section>

      {/* Section 2: "Are Conditions Similar?" Peak Comparison Tool */}
      {selectedEp ? (
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <GitCompare
                    className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                    aria-hidden="true"
                  />
                  <span>&ldquo;Are Conditions Similar?&rdquo; — Today vs Historical Peak</span>
                </CardTitle>
                <CardDescription className="mt-1 text-sm">
                  Side-by-side comparison against readings recorded strictly on or before each crash
                  episode&apos;s market peak.
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="episode-compare-select" className="text-sm font-medium">
                  Compare against:
                </label>
                <select
                  id="episode-compare-select"
                  value={selectedEp.id}
                  onChange={(e) => setSelectedEpId(e.target.value)}
                  className="bg-background h-9 max-w-full rounded-lg border px-3 text-sm font-medium"
                >
                  {episodes.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.label} ({ep.peakDate},{" "}
                      {formatPercent(ep.depthPct, { decimals: 1, signed: true })})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="bg-muted/40 grid gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-muted-foreground text-xs">Selected historical peak</div>
                <div className="mt-0.5 text-sm font-semibold">{selectedEp.label}</div>
                <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                  Peak {formatAsOf(selectedEp.peakDate)} · Drop{" "}
                  {formatPercent(selectedEp.depthPct, { decimals: 1, signed: true })}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Peak similarity</div>
                <div className="mt-0.5 text-2xl font-bold tabular-nums">
                  {formatPercent(selectedEp.similarity.similarityPct, { decimals: 1 })}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Core score comparison</div>
                <div className="mt-0.5 text-sm font-semibold tabular-nums">
                  Peak {formatScore(selectedEp.peakCoreScore)} vs today (difference{" "}
                  {formatScore(selectedEp.similarity.coreDiff, { signed: true })})
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Indicator comparison split</div>
                <div className="mt-0.5 text-sm tabular-nums">
                  <span className="font-medium text-red-700 dark:text-red-300">
                    {selectedEp.similarity.moreStretchedCount} more stretched
                  </span>{" "}
                  ·{" "}
                  <span className="font-medium text-amber-800 dark:text-amber-300">
                    {selectedEp.similarity.similarCount} similar
                  </span>{" "}
                  ·{" "}
                  <span className="font-medium text-emerald-700 dark:text-emerald-300">
                    {selectedEp.similarity.lessStretchedCount} calmer
                  </span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Core indicator</th>
                    <th className="px-3 py-2.5 text-right font-medium">Today</th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      At {formatAsOf(selectedEp.peakDate)} peak
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">Difference</th>
                    <th className="px-3 py-2.5 text-right font-medium">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedEp.similarity.indicators.map((ind) => (
                    <tr key={ind.id} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-medium">{ind.label}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {ind.todayValue !== null
                          ? formatIndicatorValue(ind.todayValue, ind.unit)
                          : "Unavailable"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {ind.peakValue !== null
                          ? formatIndicatorValue(ind.peakValue, ind.unit)
                          : "Unavailable"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 text-right tabular-nums">
                        {ind.deltaText}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <StatusChip status={ind.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Section 3: Long-History Chart + Crash Episode Library */}
      <LongHistorySpxChart spxPoints={spxLongHistory} episodes={episodes} />

      <Card className="min-w-0">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg">Detected ≥15% Crash Episode Library</CardTitle>
              <CardDescription className="mt-1 text-sm">
                Verified from S&amp;P 500 daily closes (1950+) and Shiller monthly prices
                (1871–1949). Cause notes are editable and saved locally.
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-72">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-2.5 left-3 h-4 w-4"
                aria-hidden="true"
              />
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter year or note..."
                aria-label="Filter crash episodes"
                className="pl-9 text-sm"
              />
            </div>
          </div>
          {noteStatus ? (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
              {noteStatus}
            </p>
          ) : null}
        </CardHeader>

        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[840px] border-collapse text-left text-sm">
              <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Episode</th>
                  <th className="px-3 py-2.5 font-medium">Peak to trough</th>
                  <th className="px-3 py-2.5 font-medium">Recovery date</th>
                  <th className="px-3 py-2.5 text-right font-medium">Depth</th>
                  <th className="px-3 py-2.5 text-right font-medium">Calendar days down</th>
                  <th className="px-3 py-2.5 text-right font-medium">Peak CAPE / Core score</th>
                  <th className="px-3 py-2.5 font-medium">Editable cause note</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredEpisodes.map((ep) => {
                  const peakCape = ep.peakVector.cape;
                  const isEditing = editingId === ep.id;
                  return (
                    <tr key={ep.id} className="hover:bg-muted/20 align-top">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEpId(ep.id)}
                          className="cursor-pointer text-left font-semibold underline-offset-4 hover:underline"
                        >
                          {ep.label}
                        </button>
                        <div className="text-muted-foreground mt-0.5 text-xs">
                          {ep.sourceBasis === "shiller_monthly"
                            ? "Shiller monthly"
                            : "S&P 500 daily"}
                          {ep.isNoteEdited ? " · Edited" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <div>{formatAsOf(ep.peakDate)}</div>
                        <div className="text-muted-foreground text-xs">
                          to {formatAsOf(ep.troughDate)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {ep.recoveryDate ? (
                          formatAsOf(ep.recoveryDate)
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            Unrecovered
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-red-700 tabular-nums dark:text-red-300">
                        {formatPercent(ep.depthPct, { decimals: 2, signed: true })}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatCount(ep.daysDown, "day")}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <div>{peakCape != null ? formatRatio(peakCape) : "Unavailable"}</div>
                        <div className="text-muted-foreground text-xs">
                          Core {formatScore(ep.peakCoreScore, { decimals: 1 })}
                        </div>
                      </td>
                      <td className="max-w-md px-3 py-2.5">
                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              rows={2}
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              aria-label={`Cause note for ${ep.label}`}
                              className="bg-background w-full rounded-md border p-2 text-sm"
                            />
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={savingNote}
                                onClick={() => void saveNote(ep.id)}
                              >
                                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Save</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Cancel</span>
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-muted-foreground leading-relaxed text-pretty">
                              {ep.causeNote}
                            </p>
                            <button
                              type="button"
                              onClick={() => beginEdit(ep)}
                              aria-label={`Edit note for ${ep.label}`}
                              className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer rounded p-1"
                            >
                              {ep.isNoteEdited ? (
                                <Check
                                  className="h-4 w-4 text-emerald-700 dark:text-emerald-300"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Edit3 className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
