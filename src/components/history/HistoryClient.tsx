"use client";

import * as React from "react";
import { AlertTriangle, Check, Edit3, GitCompare, Save, Search, X } from "lucide-react";
import { AnalogsRebasedChart } from "@/components/charts/AnalogsRebasedChart";
import { LongHistorySpxChart } from "@/components/charts/LongHistorySpxChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { EpisodeWithComparison, Phase3CachedBundle } from "@/lib/risk/history-cache";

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
      return <Badge variant="danger">More Stretched</Badge>;
    case "similar":
      return <Badge variant="warning">Similar</Badge>;
    case "less_stretched":
      return <Badge variant="success">Less Stretched</Badge>;
    default:
      return <Badge variant="outline">N/A at Peak</Badge>;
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            History, Crash Episodes &amp; Analogs
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {episodes.length} automatically detected crash episodes (1871–present), &ldquo;Are
            conditions similar?&rdquo; peak comparisons, and non-overlapping expanding-window
            analogs ({mode} mode).
          </p>
        </div>
        <Badge variant="info">
          No-Look-Ahead Expanding Z-Scores · Min {analogs.minSpacingTradingDays}td Spacing
        </Badge>
      </div>

      {/* Section 1: Historical Analog Engine Summary & Rebased Forward Paths */}
      <section aria-label="Historical analog distribution and forward paths" className="space-y-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Historical Analog Distribution (Top {analogs.analogCount} Separated Dates)
            </CardTitle>
            <CardDescription>{analogs.summaryNarrative}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                  <tr>
                    <th className="px-3 py-2 font-medium">Horizon</th>
                    <th className="px-3 py-2 text-right font-medium">Sample</th>
                    <th className="px-3 py-2 text-right font-medium">Median Ret</th>
                    <th className="px-3 py-2 text-right font-medium">25th–75th Pct</th>
                    <th className="px-3 py-2 text-right font-medium">10th–90th Pct</th>
                    <th className="px-3 py-2 text-right font-medium">% Negative</th>
                    <th className="px-3 py-2 text-right font-medium">Median Max DD</th>
                    <th className="px-3 py-2 text-right font-medium">Worst DD</th>
                    <th className="px-3 py-2 text-right font-medium">P(≥10% / ≥20% DD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono tabular-nums">
                  {analogs.forwardStats.map((st) => (
                    <tr key={st.horizonLabel} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-sans font-semibold">{st.horizonLabel}</td>
                      <td className="px-3 py-2 text-right">{st.count}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {st.medianReturnPct !== null ? `${st.medianReturnPct}%` : "—"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 text-right">
                        {st.p25ReturnPct !== null && st.p75ReturnPct !== null
                          ? `${st.p25ReturnPct}% to ${st.p75ReturnPct}%`
                          : "—"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 text-right">
                        {st.p10ReturnPct !== null && st.p90ReturnPct !== null
                          ? `${st.p10ReturnPct}% to ${st.p90ReturnPct}%`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {st.negativeReturnSharePct !== null ? `${st.negativeReturnSharePct}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-600 dark:text-amber-300">
                        {st.medianMaxDrawdownPct !== null ? `-${st.medianMaxDrawdownPct}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right text-red-600 dark:text-red-400">
                        {st.worstMaxDrawdownPct !== null ? `-${st.worstMaxDrawdownPct}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {st.shareDrop10Pct ?? 0}% / {st.shareDrop20Pct ?? 0}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                Showing Top 5 rebased forward trajectories below; all {analogs.allAnalogs.length}{" "}
                analogs available in table.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllAnalogs((s) => !s)}
              >
                {showAllAnalogs
                  ? "Hide Top 20 Table"
                  : `Inspect All ${analogs.allAnalogs.length} Analogs`}
              </Button>
            </div>

            {showAllAnalogs ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                  <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Similarity</th>
                      <th className="px-3 py-2">Closest Features</th>
                      <th className="px-3 py-2">Biggest Differences</th>
                      <th className="px-3 py-2 text-right">3M Ret / DD</th>
                      <th className="px-3 py-2 text-right">12M Ret / DD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {analogs.allAnalogs.map((a) => (
                      <tr key={a.date} className="hover:bg-muted/20">
                        <td className="px-3 py-1.5 font-mono">{a.rank}</td>
                        <td className="px-3 py-1.5 font-mono font-semibold">{a.date}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{a.similarityPct}%</td>
                        <td className="text-muted-foreground px-3 py-1.5 text-[11px]">
                          {a.closestMatches.join("; ")}
                        </td>
                        <td className="text-muted-foreground px-3 py-1.5 text-[11px]">
                          {a.biggestDifferences.join("; ")}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {a.forwardReturns["3M"] ?? "—"}% / -{a.forwardMaxDrawdowns["3M"] ?? "—"}%
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                          {a.forwardReturns["12M"] ?? "—"}% / -{a.forwardMaxDrawdowns["12M"] ?? "—"}
                          %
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
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <GitCompare className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <span>&ldquo;Are Conditions Similar?&rdquo; — Today vs Historical Peak</span>
                </CardTitle>
                <CardDescription className="mt-0.5">
                  Side-by-side vector check against conditions strictly on or before each crash
                  episode&apos;s market peak
                </CardDescription>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="episode-compare-select" className="text-xs font-medium">
                  Compare against:
                </label>
                <select
                  id="episode-compare-select"
                  value={selectedEp.id}
                  onChange={(e) => setSelectedEpId(e.target.value)}
                  className="bg-background h-9 rounded-lg border px-2.5 text-xs font-medium"
                >
                  {episodes.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.label} ({ep.peakDate}, {ep.depthPct.toFixed(1)}%)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="bg-muted/40 grid gap-3 rounded-xl border p-3.5 sm:grid-cols-4">
              <div>
                <div className="text-muted-foreground text-[11px]">Selected Peak</div>
                <div className="text-sm font-semibold">{selectedEp.label}</div>
                <div className="text-muted-foreground font-mono text-[11px]">
                  Peak {selectedEp.peakDate} · Depth {selectedEp.depthPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[11px]">Peak Vector Similarity</div>
                <div className="font-mono text-xl font-bold tabular-nums">
                  {selectedEp.similarity.similarityPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[11px]">Core Score Comparison</div>
                <div className="font-mono text-sm font-semibold tabular-nums">
                  Peak {selectedEp.peakCoreScore.toFixed(2)} vs Today (Δ{" "}
                  {selectedEp.similarity.coreDiff >= 0 ? "+" : ""}
                  {selectedEp.similarity.coreDiff.toFixed(2)})
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[11px]">Indicator Stretch Split</div>
                <div className="mt-0.5 text-xs">
                  <span className="text-red-600 dark:text-red-400">
                    {selectedEp.similarity.moreStretchedCount} more stretched
                  </span>{" "}
                  ·{" "}
                  <span className="text-amber-600 dark:text-amber-300">
                    {selectedEp.similarity.similarCount} similar
                  </span>{" "}
                  ·{" "}
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {selectedEp.similarity.lessStretchedCount} calmer
                  </span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                  <tr>
                    <th className="px-3 py-2 font-medium">Core Indicator</th>
                    <th className="px-3 py-2 text-right font-medium">Today</th>
                    <th className="px-3 py-2 text-right font-medium">
                      At {selectedEp.peakDate} Peak
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Difference</th>
                    <th className="px-3 py-2 text-right font-medium">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedEp.similarity.indicators.map((ind) => (
                    <tr key={ind.id} className="hover:bg-muted/20">
                      <td className="px-3 py-1.5 font-medium">{ind.label}</td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {ind.todayValue !== null
                          ? `${ind.todayValue.toFixed(2)} ${ind.unit}`
                          : "N/A"}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {ind.peakValue !== null ? `${ind.peakValue.toFixed(2)} ${ind.unit}` : "N/A"}
                      </td>
                      <td className="text-muted-foreground px-3 py-1.5 text-right font-mono tabular-nums">
                        {ind.deltaText}
                      </td>
                      <td className="px-3 py-1.5 text-right">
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

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Detected ≥15% Crash Episode Library</CardTitle>
              <CardDescription>
                Verified automatically from S&amp;P 500 daily closes (1950+) and Shiller monthly
                prices (1871–1949). Cause notes are editable and saved locally.
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 h-4 w-4"
                aria-hidden="true"
              />
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter year or note..."
                aria-label="Filter crash episodes"
                className="pl-8 text-xs"
              />
            </div>
          </div>
          {noteStatus ? (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {noteStatus}
            </p>
          ) : null}
        </CardHeader>

        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                <tr>
                  <th className="px-3 py-2 font-medium">Episode</th>
                  <th className="px-3 py-2 font-medium">Peak → Trough</th>
                  <th className="px-3 py-2 font-medium">Recovery</th>
                  <th className="px-3 py-2 text-right font-medium">Depth</th>
                  <th className="px-3 py-2 text-right font-medium">Days Down</th>
                  <th className="px-3 py-2 text-right font-medium">Peak CAPE / Core</th>
                  <th className="px-3 py-2 font-medium">Editable Cause Note</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredEpisodes.map((ep) => {
                  const peakCape = ep.peakVector.cape;
                  const isEditing = editingId === ep.id;
                  return (
                    <tr key={ep.id} className="hover:bg-muted/20 align-top">
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setSelectedEpId(ep.id)}
                          className="cursor-pointer text-left font-semibold underline-offset-4 hover:underline"
                        >
                          {ep.label}
                        </button>
                        <div className="text-muted-foreground mt-0.5 text-[10px]">
                          {ep.sourceBasis === "shiller_monthly" ? "Shiller Monthly" : "SPX Daily"}
                          {ep.isNoteEdited ? " · Edited" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        <div>{ep.peakDate}</div>
                        <div className="text-muted-foreground">→ {ep.troughDate}</div>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {ep.recoveryDate ?? (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Unrecovered
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-red-600 tabular-nums dark:text-red-400">
                        {ep.depthPct.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {ep.daysDown}d
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        <div>{peakCape != null ? `${peakCape.toFixed(1)}x` : "N/A"}</div>
                        <div className="text-muted-foreground text-[10px]">
                          Core {ep.peakCoreScore.toFixed(1)}
                        </div>
                      </td>
                      <td className="max-w-md px-3 py-2">
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <textarea
                              rows={2}
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              aria-label={`Cause note for ${ep.label}`}
                              className="bg-background w-full rounded-md border p-1.5 text-xs"
                            />
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                disabled={savingNote}
                                onClick={() => void saveNote(ep.id)}
                              >
                                <Save className="h-3 w-3" aria-hidden="true" />
                                <span>Save</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                                <span>Cancel</span>
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-muted-foreground leading-snug">{ep.causeNote}</p>
                            <button
                              type="button"
                              onClick={() => beginEdit(ep)}
                              aria-label={`Edit note for ${ep.label}`}
                              className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer rounded p-1"
                            >
                              {ep.isNoteEdited ? (
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-500"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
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
