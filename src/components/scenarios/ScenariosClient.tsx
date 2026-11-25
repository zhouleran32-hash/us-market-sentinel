"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calculator,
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
import { FarFuturePanel } from "@/components/scenarios/FarFuturePanel";
import { NearTermStrip } from "@/components/scenarios/NearTermStrip";
import { StressLabPanel } from "@/components/scenarios/StressLabPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_MEDIUM_TERM_WEIGHTS } from "@/config/scenarios";
import type { AppOperatingMode } from "@/lib/mode";
import type {
  EarlyWarningStatus,
  MediumTermWeightMap,
  Phase4ScenariosBundle,
  ScenarioHistoryPoint,
  StressLabResult,
} from "@/lib/scenarios/types";

function SignalBadge({ status }: { status: EarlyWarningStatus }) {
  if (status === "confirmed") {
    return (
      <Badge variant="danger" className="gap-1 px-1.5 py-0 text-[10px]">
        <AlertOctagon className="h-3 w-3" aria-hidden="true" />
        <span>Confirmed</span>
      </Badge>
    );
  }
  if (status === "partly_seen") {
    return (
      <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Partly seen</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1 px-1.5 py-0 text-[10px]">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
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

  return (
    <div className="space-y-8">
      {/* Page Title & Sticky Section Navigation */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Scenarios &amp; Stress Lab</h1>
            <Badge variant={initialMode === "DEMO" ? "warning" : "success"}>
              {initialMode === "DEMO" ? "DEMO DATA" : "LIVE SNAPSHOT"}
            </Badge>
            <Badge variant="outline" className="font-mono text-xs">
              As of {bundle.asOfDate}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Exclusive near-term paths, live driver-weighted medium-term narratives, two-regime Monte
            Carlo &amp; analog fan charts, historical far-future base rates, and shock testing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href="#near-term"
            className="hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 font-medium"
          >
            Near Term (1–3M)
          </a>
          <a
            href="#stress-lab"
            className="hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 font-medium"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Stress Lab</span>
          </a>
          <a
            href="#medium-term"
            className="hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 font-medium"
          >
            Medium Term (6–12M)
          </a>
          <a
            href="#fan-charts"
            className="hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 font-medium"
          >
            Fan Charts &amp; Levels
          </a>
          <a
            href="#far-future"
            className="hover:bg-muted inline-flex h-8 items-center gap-1 rounded-md border px-2.5 font-medium"
          >
            Far Future (1871+)
          </a>
        </div>
      </div>

      {saveNotice ? (
        <div
          role="status"
          className="border-primary/40 bg-primary/10 rounded-lg border px-3.5 py-2 text-xs font-medium"
        >
          {saveNotice}
        </div>
      ) : null}

      {/* SECTION 1: Near-Term (1-3M) Distribution & Full Cards */}
      <section id="near-term" className="scroll-mt-24 space-y-4">
        <NearTermStrip nearTerm={nearTerm} />

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {nearTerm.scenarios.map((sc) => (
            <Card key={sc.id} data-testid={`near-card-${sc.id}`} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm leading-snug">
                      {sc.code}. {sc.name}
                    </CardTitle>
                    <CardDescription className="text-[11px]">
                      {sc.drawdownBucketLabel}
                    </CardDescription>
                  </div>
                  <Badge variant="info" className="font-mono text-sm font-bold tabular-nums">
                    {sc.probabilityPct.toFixed(1)}%
                  </Badge>
                </div>
                <div className="text-muted-foreground font-mono text-[11px] tabular-nums">
                  90% band: {sc.uncertaintyRangePct[0]}%–{sc.uncertaintyRangePct[1]}%
                </div>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col justify-between space-y-3 text-xs">
                <div className="space-y-3">
                  <div className="bg-muted/30 grid grid-cols-2 gap-1.5 rounded-md border p-2 font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="text-muted-foreground text-[10px]">S&amp;P 500 Range</div>
                      <div className="font-semibold">
                        {sc.spxReturnRangePct[0]}% to {sc.spxReturnRangePct[1]}%
                      </div>
                      {sc.spxPriceRange[0] > 0 ? (
                        <div className="text-muted-foreground text-[10px]">
                          {sc.spxPriceRange[0].toLocaleString()}–
                          {sc.spxPriceRange[1].toLocaleString()}
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="text-muted-foreground text-[10px]">QQQ Range</div>
                      <div className="font-semibold">
                        {sc.qqqReturnRangePct[0]}% to {sc.qqqReturnRangePct[1]}%
                      </div>
                      {sc.qqqPriceRange[0] > 0 ? (
                        <div className="text-muted-foreground text-[10px]">
                          ${sc.qqqPriceRange[0]}–${sc.qqqPriceRange[1]}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <p className="text-muted-foreground leading-relaxed">{sc.triggerDescription}</p>

                  {/* Early-warning checklist */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold">Live Early-Warning Signals</div>
                    {sc.signals.map((sig) => (
                      <div
                        key={sig.id}
                        className="bg-muted/20 flex items-center justify-between gap-1.5 rounded border px-2 py-1"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[11px] font-medium">{sig.label}</div>
                          <div className="text-muted-foreground font-mono text-[10px] tabular-nums">
                            {sig.currentValueLabel}
                          </div>
                        </div>
                        <SignalBadge status={sig.status} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Expandable formula audit + episodes */}
                <details className="bg-muted/25 rounded-md border p-2">
                  <summary className="flex cursor-pointer items-center gap-1 text-[11px] font-medium">
                    <Calculator className="h-3 w-3" aria-hidden="true" />
                    <span>How we got {sc.probabilityPct.toFixed(1)}% &amp; analogs</span>
                  </summary>
                  <div className="text-muted-foreground mt-2 space-y-1.5 text-[11px]">
                    <p>{sc.formulaAudit.formulaText}</p>
                    <div>
                      <span className="text-foreground font-medium">Analog episodes: </span>
                      {sc.matchingEpisodes.length > 0
                        ? sc.matchingEpisodes.join("; ")
                        : "Low historical density in bin"}
                    </div>
                  </div>
                </details>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* SECTION 2: Interactive Stress Lab & Reverse Stress Test */}
      <StressLabPanel initialBaseline={initialStressBaseline} />

      {/* SECTION 3: Medium-Term Narrative Scenarios (6–12 Months) */}
      <section id="medium-term" className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Compass className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Medium-Term Narrative Scenarios (6–12 Months)</span>
            </h2>
            <p className="text-muted-foreground text-xs">
              Softmax over weighted live driver match scores anchored to Core 12M drawdown base rate
              ({mediumTerm.core12m20PctProb.toFixed(1)}% &ge;20% historical odds). Total ={" "}
              {mediumTerm.scenarios.reduce((a, s) => a + s.probabilityPct, 0).toFixed(1)}%.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingWeights((prev) => !prev)}
            >
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{editingWeights ? "Close Weight Editor" : "Edit Driver Weights"}</span>
            </Button>
          </div>
        </div>

        {editingWeights ? (
          <Card className="border-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Customize Medium-Term Driver Weights</CardTitle>
              <CardDescription className="text-xs">
                Adjust relative emphasis (0.0x to 2.5x) on live macro/market drivers, then save to
                recompute probabilities in SQLite.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {mediumTerm.scenarios.map((sc) => (
                  <div key={sc.id} className="bg-muted/25 space-y-2 rounded-lg border p-3">
                    <div className="text-xs font-semibold">{sc.name}</div>
                    {sc.drivers.map((d) => {
                      const val = draftWeights[sc.id]?.[d.id] ?? d.weight;
                      return (
                        <div key={d.id} className="space-y-1 text-[11px]">
                          <div className="flex justify-between">
                            <span className="truncate">{d.label}</span>
                            <span className="font-mono tabular-nums">{val.toFixed(1)}x</span>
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
                            className="accent-primary h-1 w-full cursor-pointer"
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
                  Restore Defaults
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingWeights}
                  onClick={() => void saveDriverWeights(draftWeights)}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Weights</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {mediumTerm.scenarios.map((sc) => (
            <Card key={sc.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">{sc.name}</CardTitle>
                    <CardDescription className="text-[11px]">
                      {sc.historicalArchetype}
                    </CardDescription>
                  </div>
                  <Badge variant="info" className="font-mono text-sm font-bold tabular-nums">
                    {sc.probabilityPct.toFixed(1)}%
                  </Badge>
                </div>
                <div className="text-muted-foreground flex flex-wrap gap-3 font-mono text-[11px] tabular-nums">
                  <span>
                    Range: {sc.uncertaintyRangePct[0]}%–{sc.uncertaintyRangePct[1]}%
                  </span>
                  <span>Match: {Math.round(sc.rawDriverScore * 100)}%</span>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                <div className="bg-muted/30 grid grid-cols-3 gap-2 rounded-md border p-2 font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="text-muted-foreground text-[10px]">6–12M SPX</div>
                    <div className="font-semibold">
                      {sc.spxReturnRangePct[0]}% to {sc.spxReturnRangePct[1]}%
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">6–12M QQQ</div>
                    <div className="font-semibold">
                      {sc.qqqReturnRangePct[0]}% to {sc.qqqReturnRangePct[1]}%
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">Typical DD</div>
                    <div className="font-semibold text-rose-400">
                      -{sc.maxDrawdownRangePct[0]}% to -{sc.maxDrawdownRangePct[1]}%
                    </div>
                  </div>
                </div>

                <p className="text-muted-foreground leading-relaxed">{sc.triggerDescription}</p>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold">Live Regime Driver Checklist</div>
                  {sc.drivers.map((d) => (
                    <div
                      key={d.id}
                      className="bg-muted/20 flex items-center justify-between gap-2 rounded border px-2 py-1"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">
                          {d.label}{" "}
                          <span className="text-muted-foreground font-mono text-[10px]">
                            ({d.weight.toFixed(1)}x)
                          </span>
                        </div>
                        <div className="text-muted-foreground font-mono text-[10px] tabular-nums">
                          {d.currentReading}
                        </div>
                      </div>
                      <SignalBadge status={d.status} />
                    </div>
                  ))}
                </div>

                <div className="bg-muted/15 text-muted-foreground space-y-1 rounded border p-2 text-[11px]">
                  <div>
                    <span className="text-foreground font-medium">Pushes higher: </span>
                    {sc.higherLowerTriggers.pushHigher}
                  </div>
                  <div>
                    <span className="text-foreground font-medium">Pushes lower: </span>
                    {sc.higherLowerTriggers.pushLower}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* SECTION 4: Fan Charts (Analog Primary vs 10,000-Path Two-Regime Monte Carlo) & Key Levels */}
      <section id="fan-charts" className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <BarChart3 className="text-primary h-4 w-4" aria-hidden="true" />
              <span>12-Month Return Fan Charts &amp; Key Levels</span>
            </h2>
            <p className="text-muted-foreground text-xs">
              Primary: {fanAndMc.analogCount} similarity-weighted historical analogs · Secondary:{" "}
              {fanAndMc.mcPaths.toLocaleString()}-path two-regime Monte Carlo (Calm vol{" "}
              {fanAndMc.calmAnnVolPct}% vs Stressed vol {fanAndMc.stressedAnnVolPct}%, initial
              stressed weight {fanAndMc.initialStressedWeightPct}%, seed #{fanAndMc.mcSeed}).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="bg-muted/40 inline-flex rounded-lg border p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFanAsset("SPX")}
                data-testid="fan-asset-spx"
                className={`rounded-md px-3 py-1 font-medium transition-colors ${
                  fanAsset === "SPX"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                S&amp;P 500 ({fanAndMc.currentSpx.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => setFanAsset("QQQ")}
                data-testid="fan-asset-qqq"
                className={`rounded-md px-3 py-1 font-medium transition-colors ${
                  fanAsset === "QQQ"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                QQQ (${fanAndMc.currentQqq.toFixed(1)}, {fanAndMc.qqqDownsideBeta.toFixed(2)}x beta)
              </button>
            </div>
          </div>
        </div>

        {/* Material Disagreement Alert */}
        <div
          data-testid="material-disagreement-banner"
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
            fanAndMc.materialDisagreement.severity === "material"
              ? "border-rose-500/40 bg-rose-500/10"
              : fanAndMc.materialDisagreement.severity === "moderate"
                ? "border-amber-500/40 bg-amber-500/10"
                : "border-emerald-500/30 bg-emerald-500/10"
          }`}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-semibold">{fanAndMc.materialDisagreement.headline}</div>
            {fanAndMc.materialDisagreement.reasons.map((r) => (
              <div key={r} className="text-muted-foreground">
                {r}
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <ScenarioFanChart
            testId="analog-fan-chart"
            title={`Primary: Historical Analog Resampling (${fanAsset})`}
            subtitle={`5th / 25th / 50th / 75th / 95th percentiles weighted by ${fanAndMc.analogCount} nearest separated dates`}
            points={fanAndMc.analogFan}
            symbol={fanAsset}
            currentPrice={fanAsset === "SPX" ? fanAndMc.currentSpx : fanAndMc.currentQqq}
            accentHex="#38bdf8"
          />
          <ScenarioFanChart
            testId="mc-fan-chart"
            title={`Secondary: Two-Regime Monte Carlo (${fanAsset})`}
            subtitle={`${fanAndMc.mcPaths.toLocaleString()} Markov-switching paths anchored to composite risk ${bundle.compositeScore.toFixed(2)}/10`}
            points={fanAndMc.monteCarloFan}
            symbol={fanAsset}
            currentPrice={fanAsset === "SPX" ? fanAndMc.currentSpx : fanAndMc.currentQqq}
            accentHex="#f59e0b"
          />
        </div>

        {/* Monte Carlo Drawdown Touch Odds + Key Levels Table */}
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Path Touch Probabilities (Before Horizon)</CardTitle>
              <CardDescription className="text-xs">
                Exact Monte Carlo intrapath minimum vs empirical analog frequencies (S&amp;P 500
                drops).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-2 font-medium">Horizon</th>
                      <th className="py-2 pr-2 text-right font-medium">MC Touch -10%</th>
                      <th className="py-2 pr-2 text-right font-medium">MC Touch -20%</th>
                      <th className="py-2 pr-2 text-right font-medium">MC Touch -30%</th>
                      <th className="py-2 text-right font-medium">Analog -20%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-mono tabular-nums">
                    {fanAndMc.touchProbabilities.map((t) => (
                      <tr key={t.horizonLabel}>
                        <td className="py-2 pr-2 font-sans font-semibold">{t.horizonLabel}</td>
                        <td className="py-2 pr-2 text-right">{t.mcTouch10Pct.toFixed(1)}%</td>
                        <td className="py-2 pr-2 text-right font-semibold text-amber-400">
                          {t.mcTouch20Pct.toFixed(1)}%
                        </td>
                        <td className="py-2 pr-2 text-right font-semibold text-rose-400">
                          {t.mcTouch30Pct.toFixed(1)}%
                        </td>
                        <td className="text-muted-foreground py-2 text-right">
                          {t.analogTouch20Pct !== null ? `${t.analogTouch20Pct.toFixed(1)}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7" data-testid="key-levels-card">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">Key Levels &amp; Distance Table</CardTitle>
                  <CardDescription className="text-xs">
                    ATH drawdown thresholds, 200-DMA, and prior correction lows with 3M/12M touch
                    odds.
                  </CardDescription>
                </div>
                <div className="bg-muted/40 inline-flex rounded-lg border p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setKeyLevelTab("SPX")}
                    className={`rounded-md px-2.5 py-1 font-medium ${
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
                    className={`rounded-md px-2.5 py-1 font-medium ${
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
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-2 font-medium">Level ({keyLevelTab})</th>
                      <th className="py-2 pr-2 text-right font-medium">Price</th>
                      <th className="py-2 pr-2 text-right font-medium">% Away</th>
                      <th className="py-2 pr-2 text-right font-medium">MC 3M Touch</th>
                      <th className="py-2 text-right font-medium">MC 12M Touch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-mono tabular-nums">
                    {filteredLevels.map((lvl) => (
                      <tr key={`${lvl.symbol}-${lvl.label}`}>
                        <td className="py-2 pr-2 font-sans">
                          <div className="font-medium">{lvl.label}</div>
                          <div className="text-muted-foreground text-[10px]">{lvl.basisNote}</div>
                        </td>
                        <td className="py-2 pr-2 text-right font-semibold">
                          {lvl.symbol === "SPX"
                            ? Math.round(lvl.levelPrice).toLocaleString()
                            : `$${lvl.levelPrice.toFixed(1)}`}
                        </td>
                        <td
                          className={`py-2 pr-2 text-right ${
                            lvl.distancePct <= -15 ? "text-rose-400" : "text-amber-400"
                          }`}
                        >
                          {lvl.distancePct >= 0 ? "+" : ""}
                          {lvl.distancePct.toFixed(1)}%
                        </td>
                        <td className="py-2 pr-2 text-right">
                          {lvl.mcTouch3mPct !== null ? `${lvl.mcTouch3mPct.toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-2 text-right">
                          {lvl.mcTouch12mPct !== null ? `${lvl.mcTouch12mPct.toFixed(1)}%` : "—"}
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
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <History className="text-primary h-4 w-4" aria-hidden="true" />
            <span>Scenario Probability History</span>
          </h2>
          <Link
            href="/history"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs underline underline-offset-4"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Compare against Historical Crashes &amp; Analogs</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <ScenarioHistoryChart history={history} />
      </section>
    </div>
  );
}
