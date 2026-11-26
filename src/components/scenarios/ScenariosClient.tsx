"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Compass,
  GitBranch,
  History,
  Info,
  Save,
  Sliders,
} from "lucide-react";
import { ScenarioFanChart } from "@/components/charts/ScenarioFanChart";
import { ScenarioHistoryChart } from "@/components/charts/ScenarioHistoryChart";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { FarFuturePanel } from "@/components/scenarios/FarFuturePanel";
import { NearTermStrip } from "@/components/scenarios/NearTermStrip";
import { StressLabPanel } from "@/components/scenarios/StressLabPanel";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_MEDIUM_TERM_WEIGHTS } from "@/config/scenarios";
import {
  formatAsOf,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRatio,
  formatScore,
} from "@/lib/format";
import type { AppOperatingMode } from "@/lib/mode";
import type {
  EarlyWarningStatus,
  MediumTermWeightMap,
  Phase4ScenariosBundle,
  ScenarioHistoryPoint,
  StressLabResult,
} from "@/lib/scenarios/types";
import { summarizeScenariosPage } from "@/lib/summary/page-summaries";

function SignalBadge({ status }: { status: EarlyWarningStatus }) {
  if (status === "confirmed") {
    return (
      <Badge variant="danger" className="gap-1">
        <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Confirmed</span>
      </Badge>
    );
  }
  if (status === "partly_seen") {
    return (
      <Badge variant="warning" className="gap-1">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Partly seen</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Not seen</span>
    </Badge>
  );
}

export function ScenariosClient({
  initialBundle,
  initialHistory,
  initialStressBaseline,
  initialMode,
}: {
  initialBundle: Phase4ScenariosBundle;
  initialHistory: ScenarioHistoryPoint[];
  initialStressBaseline: StressLabResult;
  initialMode: AppOperatingMode;
}) {
  const [bundle, setBundle] = React.useState<Phase4ScenariosBundle>(initialBundle);
  const [history, setHistory] = React.useState<ScenarioHistoryPoint[]>(initialHistory);
  const [fanAsset, setFanAsset] = React.useState<"SPX" | "QQQ">("SPX");
  const [keyLevelTab, setKeyLevelTab] = React.useState<"SPX" | "QQQ">("SPX");
  const [editingWeights, setEditingWeights] = React.useState(false);
  const [draftWeights, setDraftWeights] = React.useState<MediumTermWeightMap>(
    initialBundle.mediumTerm.weights
  );
  const [savingWeights, setSavingWeights] = React.useState(false);
  const [saveNotice, setSaveNotice] = React.useState<string | null>(null);

  async function saveDriverWeights(nextWeights: MediumTermWeightMap) {
    setSavingWeights(true);
    setSaveNotice(null);
    try {
      const res = await fetch("/api/scenarios/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediumWeights: nextWeights }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        bundle: Phase4ScenariosBundle;
        history: ScenarioHistoryPoint[];
      };
      setBundle(json.bundle);
      setHistory(json.history);
      setDraftWeights(json.bundle.mediumTerm.weights);
      setEditingWeights(false);
      setSaveNotice("Medium-term driver weights saved and probabilities updated.");
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : "Failed to update weights.");
    } finally {
      setSavingWeights(false);
    }
  }

  async function handleSaveStructuralNote(scenarioId: string, description: string) {
    const res = await fetch("/api/scenarios/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuralNotes: { [scenarioId]: description } }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      bundle: Phase4ScenariosBundle;
      history: ScenarioHistoryPoint[];
    };
    setBundle(json.bundle);
    setHistory(json.history);
  }

  const { nearTerm, mediumTerm, farFuture, fanAndMc } = bundle;
  const filteredLevels = fanAndMc.keyLevels.filter((k) => k.symbol === keyLevelTab);

  const sumCDE = nearTerm.scenarios
    .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
    .reduce((acc, s) => acc + s.probabilityPct, 0);
  const dominantNear = nearTerm.scenarios.reduce(
    (best, cur) => (cur.probabilityPct > best.probabilityPct ? cur : best),
    nearTerm.scenarios[0] ?? { name: "Consolidation", probabilityPct: 0 }
  );
  const confirmedWarnings = nearTerm.scenarios
    .flatMap((s) => s.signals)
    .filter((sig) => sig.status === "confirmed").length;

  const pageSummary = summarizeScenariosPage({
    sumCDE,
    dominantLabel: dominantNear.name,
    dominantPct: dominantNear.probabilityPct,
    confirmedWarnings,
  });

  return (
    <div className="min-w-0 space-y-8">
      <PageHeaderSummary
        title="Scenarios & Stress Lab"
        subtitle="Forward scenario odds, driver-weighted medium-term paths, analog and Monte Carlo fan charts, far-future base rates, and reverse stress testing."
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant={initialMode === "DEMO" ? "warning" : "success"}>
              {initialMode === "DEMO" ? "Demo data" : "Live snapshot"}
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              Data as of {formatAsOf(bundle.asOfDate)}
            </Badge>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <a
              href="#near-term"
              className="hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 font-medium"
            >
              Near term (1–3M)
            </a>
            <a
              href="#stress-lab"
              className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 font-medium"
            >
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Stress lab</span>
            </a>
            <a
              href="#medium-term"
              className="hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 font-medium"
            >
              Medium term (6–12M)
            </a>
            <a
              href="#fan-charts"
              className="hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 font-medium"
            >
              Fan charts
            </a>
            <a
              href="#far-future"
              className="hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 font-medium"
            >
              Far future (1871+)
            </a>
          </div>
        }
      />

      {saveNotice ? (
        <div
          role="status"
          className="border-primary/40 bg-primary/10 text-foreground rounded-lg border px-4 py-2.5 text-sm font-medium"
        >
          {saveNotice}
        </div>
      ) : null}

      {/* SECTION 1: Near-Term (1-3M) Distribution & Full Cards */}
      <section id="near-term" className="scroll-mt-24 space-y-6">
        <NearTermStrip nearTerm={nearTerm} />

        <div className="grid items-start gap-6 md:grid-cols-2 lg:grid-cols-3">
          {nearTerm.scenarios.map((sc) => (
            <Card key={sc.id} data-testid={`near-card-${sc.id}`} className="min-w-0">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg leading-snug font-semibold text-balance">
                  Scenario {sc.code}: {sc.name}
                </CardTitle>
                <CardDescription className="text-sm leading-snug">
                  {sc.drawdownBucketLabel}
                </CardDescription>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-3xl font-bold tracking-tight tabular-nums">
                    {formatPercent(sc.probabilityPct, { decimals: 1 })}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    90% range: {formatPercent(sc.uncertaintyRangePct[0], { decimals: 0 })} to{" "}
                    {formatPercent(sc.uncertaintyRangePct[1], { decimals: 0 })}
                  </span>
                </div>
              </CardHeader>

              <CardContent className="space-y-4 text-sm">
                <div className="bg-muted/30 grid grid-cols-2 gap-3 rounded-lg border p-3 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs">S&amp;P 500 return</div>
                    <div className="mt-0.5 font-semibold">
                      {formatPercent(sc.spxReturnRangePct[0], { decimals: 0, signed: true })} to{" "}
                      {formatPercent(sc.spxReturnRangePct[1], { decimals: 0, signed: true })}
                    </div>
                    {sc.spxPriceRange[0] > 0 ? (
                      <div className="text-muted-foreground mt-0.5 text-xs">
                        {formatNumber(sc.spxPriceRange[0], { decimals: 0 })} to{" "}
                        {formatNumber(sc.spxPriceRange[1], { decimals: 0 })}
                      </div>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs">QQQ return</div>
                    <div className="mt-0.5 font-semibold">
                      {formatPercent(sc.qqqReturnRangePct[0], { decimals: 0, signed: true })} to{" "}
                      {formatPercent(sc.qqqReturnRangePct[1], { decimals: 0, signed: true })}
                    </div>
                    {sc.qqqPriceRange[0] > 0 ? (
                      <div className="text-muted-foreground mt-0.5 text-xs">
                        {formatCurrency(sc.qqqPriceRange[0], { decimals: 0 })} to{" "}
                        {formatCurrency(sc.qqqPriceRange[1], { decimals: 0 })}
                      </div>
                    ) : null}
                  </div>
                </div>

                <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                  {sc.triggerDescription}
                </p>

                <DetailsToggle label="Early-warning checklist and historical analogs">
                  <div className="space-y-3 pt-1">
                    <div className="space-y-2">
                      <div className="text-foreground text-xs font-semibold">
                        Live early-warning signals
                      </div>
                      {sc.signals.map((sig) => (
                        <div
                          key={sig.id}
                          className="bg-muted/20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded border px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{sig.label}</div>
                            <div className="text-muted-foreground text-xs tabular-nums">
                              {sig.currentValueLabel}
                            </div>
                          </div>
                          <SignalBadge status={sig.status} />
                        </div>
                      ))}
                    </div>

                    <div className="bg-muted/25 text-muted-foreground space-y-1.5 rounded-lg border p-3 text-xs leading-relaxed">
                      <p>{sc.formulaAudit.formulaText}</p>
                      <div>
                        <span className="text-foreground font-medium">Analog episodes: </span>
                        {sc.matchingEpisodes.length > 0
                          ? sc.matchingEpisodes.join("; ")
                          : "Low historical episode density in this risk bucket."}
                      </div>
                    </div>
                  </div>
                </DetailsToggle>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* SECTION 2: Interactive Stress Lab & Reverse Stress Test */}
      <StressLabPanel initialBaseline={initialStressBaseline} />

      {/* SECTION 3: Medium-Term Narrative Scenarios (6–12 Months) */}
      <section id="medium-term" className="scroll-mt-24 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-balance">
              <Compass className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Medium-Term Narrative Scenarios (6 to 12 Months)</span>
            </h2>
            <p className="text-muted-foreground prose-measure mt-1 text-sm leading-relaxed text-pretty">
              Weighted by live macro and credit drivers and anchored to historical{" "}
              {formatPercent(mediumTerm.core12m20PctProb, { decimals: 1 })} 12-month drawdown odds.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditingWeights((prev) => !prev)}
          >
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{editingWeights ? "Close weight editor" : "Edit driver weights"}</span>
          </Button>
        </div>

        {editingWeights ? (
          <Card className="border-primary/40">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Customize Medium-Term Driver Weights</CardTitle>
              <CardDescription className="text-sm">
                Adjust relative emphasis (0.0× to 2.5×) on live drivers, then save to recompute
                scenario probabilities.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {mediumTerm.scenarios.map((sc) => (
                  <div key={sc.id} className="bg-muted/25 space-y-2.5 rounded-lg border p-3.5">
                    <div className="text-sm font-semibold">{sc.name}</div>
                    {sc.drivers.map((d) => {
                      const val = draftWeights[sc.id]?.[d.id] ?? d.weight;
                      return (
                        <div key={d.id} className="space-y-1 text-xs">
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                            <span className="truncate">{d.label}</span>
                            <span className="font-medium tabular-nums">{formatRatio(val)}</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={2.5}
                            step={0.1}
                            value={val}
                            onChange={(e) => {
                              const nextVal = Number(e.target.value);
                              setDraftWeights((prev) => ({
                                ...prev,
                                [sc.id]: {
                                  ...prev[sc.id],
                                  [d.id]: nextVal,
                                },
                              }));
                            }}
                            className="accent-primary h-1.5 w-full cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDraftWeights(DEFAULT_MEDIUM_TERM_WEIGHTS)}
                >
                  Restore defaults
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingWeights}
                  onClick={() => void saveDriverWeights(draftWeights)}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save weights</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid items-start gap-6 md:grid-cols-2 lg:grid-cols-3">
          {mediumTerm.scenarios.map((sc) => (
            <Card key={sc.id} className="min-w-0">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg leading-snug font-semibold text-balance">
                  {sc.name}
                </CardTitle>
                <CardDescription className="text-sm">{sc.historicalArchetype}</CardDescription>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-3xl font-bold tracking-tight tabular-nums">
                    {formatPercent(sc.probabilityPct, { decimals: 1 })}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    Range {formatPercent(sc.uncertaintyRangePct[0], { decimals: 0 })} to{" "}
                    {formatPercent(sc.uncertaintyRangePct[1], { decimals: 0 })} · Driver match{" "}
                    {formatPercent(sc.rawDriverScore * 100, { decimals: 0 })}
                  </span>
                </div>
              </CardHeader>

              <CardContent className="space-y-4 text-sm">
                <div className="bg-muted/30 grid grid-cols-2 gap-3 rounded-lg border p-3 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs">6–12 month S&amp;P 500</div>
                    <div className="mt-0.5 font-semibold">
                      {formatPercent(sc.spxReturnRangePct[0], { decimals: 0, signed: true })} to{" "}
                      {formatPercent(sc.spxReturnRangePct[1], { decimals: 0, signed: true })}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs">6–12 month QQQ</div>
                    <div className="mt-0.5 font-semibold">
                      {formatPercent(sc.qqqReturnRangePct[0], { decimals: 0, signed: true })} to{" "}
                      {formatPercent(sc.qqqReturnRangePct[1], { decimals: 0, signed: true })}
                    </div>
                  </div>
                  <div className="col-span-2 border-t pt-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                      <span className="text-muted-foreground text-xs">
                        Typical peak-to-trough drop
                      </span>
                      <span className="font-semibold text-red-700 dark:text-red-300">
                        {formatPercent(-sc.maxDrawdownRangePct[0], { decimals: 0, signed: true })}{" "}
                        to{" "}
                        {formatPercent(-sc.maxDrawdownRangePct[1], { decimals: 0, signed: true })}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-muted-foreground prose-measure leading-relaxed text-pretty">
                  {sc.triggerDescription}
                </p>

                <DetailsToggle label="Live driver checklist and triggers">
                  <div className="space-y-3 pt-1">
                    <div className="space-y-2">
                      <div className="text-foreground text-xs font-semibold">
                        Live regime drivers
                      </div>
                      {sc.drivers.map((d) => (
                        <div
                          key={d.id}
                          className="bg-muted/20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded border px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{d.label}</div>
                            <div className="text-muted-foreground text-xs tabular-nums">
                              {d.currentReading} · Weight {formatRatio(d.weight)}
                            </div>
                          </div>
                          <SignalBadge status={d.status} />
                        </div>
                      ))}
                    </div>

                    <div className="bg-muted/15 text-muted-foreground space-y-1.5 rounded-lg border p-3 text-xs leading-relaxed">
                      <div>
                        <span className="text-foreground font-medium">Pushes higher: </span>
                        {sc.higherLowerTriggers.pushHigher}
                      </div>
                      <div>
                        <span className="text-foreground font-medium">Pushes lower: </span>
                        {sc.higherLowerTriggers.pushLower}
                      </div>
                    </div>
                  </div>
                </DetailsToggle>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* SECTION 4: Fan Charts (Analog Primary vs 10,000-Path Two-Regime Monte Carlo) & Key Levels */}
      <section id="fan-charts" className="min-w-0 scroll-mt-24 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-balance">
              <BarChart3 className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>12-Month Return Fan Charts and Key Price Levels</span>
            </h2>
            <p className="text-muted-foreground prose-measure mt-1 text-sm leading-relaxed text-pretty">
              Primary projection uses {fanAndMc.analogCount} historical analogs. Secondary
              projection runs {formatNumber(fanAndMc.mcPaths, { decimals: 0 })} two-regime Monte
              Carlo paths (calm volatility {formatPercent(fanAndMc.calmAnnVolPct, { decimals: 0 })}{" "}
              versus stressed volatility{" "}
              {formatPercent(fanAndMc.stressedAnnVolPct, { decimals: 0 })}, initial stressed weight{" "}
              {formatPercent(fanAndMc.initialStressedWeightPct, { decimals: 0 })}).
            </p>
          </div>

          <div className="bg-muted/40 flex flex-wrap rounded-lg border p-1 text-sm">
            <button
              type="button"
              onClick={() => setFanAsset("SPX")}
              data-testid="fan-asset-spx"
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                fanAsset === "SPX"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              S&amp;P 500 ({formatNumber(fanAndMc.currentSpx, { decimals: 0 })})
            </button>
            <button
              type="button"
              onClick={() => setFanAsset("QQQ")}
              data-testid="fan-asset-qqq"
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                fanAsset === "QQQ"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              QQQ ({formatCurrency(fanAndMc.currentQqq, { decimals: 1 })}, beta{" "}
              {formatRatio(fanAndMc.qqqDownsideBeta, { decimals: 2 })})
            </button>
          </div>
        </div>

        {/* Material Disagreement Alert */}
        <div
          data-testid="material-disagreement-banner"
          className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${
            fanAndMc.materialDisagreement.severity === "material"
              ? "border-red-600/35 bg-red-500/10"
              : fanAndMc.materialDisagreement.severity === "moderate"
                ? "border-amber-600/35 bg-amber-500/10"
                : "border-emerald-600/30 bg-emerald-500/10"
          }`}
        >
          <Info className="text-foreground mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <div className="text-foreground font-semibold">
              {fanAndMc.materialDisagreement.headline}
            </div>
            {fanAndMc.materialDisagreement.reasons.map((r) => (
              <div key={r} className="text-muted-foreground text-sm leading-relaxed">
                {r}
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <ScenarioFanChart
            testId="analog-fan-chart"
            title={`Primary: Historical Analog Resampling (${fanAsset})`}
            subtitle={`5th to 95th percentile price cones weighted by ${fanAndMc.analogCount} historical dates`}
            points={fanAndMc.analogFan}
            symbol={fanAsset}
            currentPrice={fanAsset === "SPX" ? fanAndMc.currentSpx : fanAndMc.currentQqq}
            accentHex="#0284c7"
          />
          <ScenarioFanChart
            testId="mc-fan-chart"
            title={`Secondary: Two-Regime Monte Carlo (${fanAsset})`}
            subtitle={`${formatNumber(fanAndMc.mcPaths, { decimals: 0 })} simulated paths anchored to composite risk ${formatScore(bundle.compositeScore)} out of 10`}
            points={fanAndMc.monteCarloFan}
            symbol={fanAsset}
            currentPrice={fanAsset === "SPX" ? fanAndMc.currentSpx : fanAndMc.currentQqq}
            accentHex="#b45309"
          />
        </div>

        {/* Monte Carlo Drawdown Touch Odds + Key Levels Table */}
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <Card className="min-w-0 lg:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Path Touch Probabilities</CardTitle>
              <CardDescription className="text-sm">
                Chance of touching each S&amp;P 500 drawdown before the horizon ends.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-foreground border-b text-xs">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Horizon</th>
                      <th className="py-2 pr-3 text-right font-medium">Monte Carlo −10%</th>
                      <th className="py-2 pr-3 text-right font-medium">Monte Carlo −20%</th>
                      <th className="py-2 pr-3 text-right font-medium">Monte Carlo −30%</th>
                      <th className="py-2 text-right font-medium">Analog −20%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {fanAndMc.touchProbabilities.map((t) => (
                      <tr key={t.horizonLabel}>
                        <td className="py-2.5 pr-3 font-semibold">{t.horizonLabel}</td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatPercent(t.mcTouch10Pct, { decimals: 1 })}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-amber-800 dark:text-amber-300">
                          {formatPercent(t.mcTouch20Pct, { decimals: 1 })}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-red-700 dark:text-red-300">
                          {formatPercent(t.mcTouch30Pct, { decimals: 1 })}
                        </td>
                        <td className="text-muted-foreground py-2.5 text-right">
                          {t.analogTouch20Pct !== null
                            ? formatPercent(t.analogTouch20Pct, { decimals: 1 })
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="min-w-0 lg:col-span-7" data-testid="key-levels-card">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">Key Index Levels &amp; Distance</CardTitle>
                  <CardDescription className="text-sm">
                    All-time-high drawdowns, 200-day moving average, and prior cycle lows.
                  </CardDescription>
                </div>
                <div className="bg-muted/40 inline-flex rounded-lg border p-1 text-sm">
                  <button
                    type="button"
                    onClick={() => setKeyLevelTab("SPX")}
                    className={`rounded-md px-3 py-1 font-medium ${
                      keyLevelTab === "SPX"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    SPX
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeyLevelTab("QQQ")}
                    className={`rounded-md px-3 py-1 font-medium ${
                      keyLevelTab === "QQQ"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    QQQ
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-foreground border-b text-xs">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Reference level ({keyLevelTab})</th>
                      <th className="py-2 pr-3 text-right font-medium">Price</th>
                      <th className="py-2 pr-3 text-right font-medium">Distance</th>
                      <th className="py-2 pr-3 text-right font-medium">3-month touch</th>
                      <th className="py-2 text-right font-medium">12-month touch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {filteredLevels.map((lvl) => (
                      <tr key={`${lvl.symbol}-${lvl.label}`}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{lvl.label}</div>
                          <div className="text-muted-foreground text-xs">{lvl.basisNote}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          {lvl.symbol === "SPX"
                            ? formatNumber(lvl.levelPrice, { decimals: 0 })
                            : formatCurrency(lvl.levelPrice, { decimals: 1 })}
                        </td>
                        <td
                          className={`py-2.5 pr-3 text-right font-medium ${
                            lvl.distancePct <= -15
                              ? "text-red-700 dark:text-red-300"
                              : "text-amber-800 dark:text-amber-300"
                          }`}
                        >
                          {formatPercent(lvl.distancePct, { decimals: 1, signed: true })}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {lvl.mcTouch3mPct !== null
                            ? formatPercent(lvl.mcTouch3mPct, { decimals: 1 })
                            : "—"}
                        </td>
                        <td className="py-2.5 text-right">
                          {lvl.mcTouch12mPct !== null
                            ? formatPercent(lvl.mcTouch12mPct, { decimals: 1 })
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* SECTION 5: Far Future Base Rates (1871+) */}
      <FarFuturePanel farFuture={farFuture} onSaveStructuralNote={handleSaveStructuralNote} />

      {/* SECTION 6: Historical Scenario Shifts */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <History className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Scenario Probability History</span>
          </h2>
          <Link
            href="/history"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm underline underline-offset-4"
          >
            <GitBranch className="h-4 w-4" aria-hidden="true" />
            <span>Compare against historical crashes and analogs</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <ScenarioHistoryChart history={history} />
      </section>
    </div>
  );
}
