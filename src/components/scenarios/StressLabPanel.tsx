"use client";

import * as React from "react";
import { Flame, RotateCcw, Sliders, Sparkles } from "lucide-react";
import { RiskBandBadge } from "@/components/risk/RiskBandBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_STRESS_SHOCKS } from "@/config/scenarios";
import type { RiskBandName } from "@/lib/risk/scoring";
import type { StressLabResult, StressShockInput } from "@/lib/scenarios/types";

interface SliderDef {
  key: keyof StressShockInput;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  format: (v: number) => string;
}

const SLIDER_DEFS: SliderDef[] = [
  {
    key: "hyOasDeltaBps",
    label: "HY Credit Spread Shock",
    min: -100,
    max: 550,
    step: 10,
    unit: "bps",
    format: (v) => `${v >= 0 ? "+" : ""}${v} bps`,
  },
  {
    key: "vixDeltaPts",
    label: "VIX Volatility Shock",
    min: -10,
    max: 50,
    step: 1,
    unit: "pts",
    format: (v) => `${v >= 0 ? "+" : ""}${v} pts`,
  },
  {
    key: "yield10yDeltaBps",
    label: "10-Year Yield Shock",
    min: -200,
    max: 250,
    step: 10,
    unit: "bps",
    format: (v) => `${v >= 0 ? "+" : ""}${v} bps`,
  },
  {
    key: "oilDeltaPct",
    label: "Crude Oil Shock",
    min: -50,
    max: 120,
    step: 5,
    unit: "%",
    format: (v) => `${v >= 0 ? "+" : ""}${v}%`,
  },
  {
    key: "unrateDeltaPp",
    label: "Unemployment Rate Shock",
    min: -1.0,
    max: 3.5,
    step: 0.1,
    unit: "pp",
    format: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)} pp`,
  },
  {
    key: "capeShockPct",
    label: "Equities / CAPE Compression",
    min: -35,
    max: 20,
    step: 1,
    unit: "%",
    format: (v) => `${v >= 0 ? "+" : ""}${v}%`,
  },
];

export function StressLabPanel({ initialBaseline }: { initialBaseline: StressLabResult }) {
  const [shocks, setShocks] = React.useState<StressShockInput>({ ...DEFAULT_STRESS_SHOCKS });
  const [result, setResult] = React.useState<StressLabResult>(initialBaseline);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const timerRef = React.useRef<number | null>(null);

  const runShocks = React.useCallback(async (nextShocks: StressShockInput) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/scenarios/stress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "shocks", shocks: nextShocks }),
      });
      if (!res.ok) throw new Error(`Stress evaluation HTTP ${res.status}`);
      const json = (await res.json()) as StressLabResult;
      setResult(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to compute stress test.");
    } finally {
      setLoading(false);
    }
  }, []);

  function handleSliderChange(key: keyof StressShockInput, rawValue: number) {
    const next = { ...shocks, [key]: rawValue };
    setShocks(next);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void runShocks(next);
    }, 140);
  }

  async function handleReverseStress() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/scenarios/stress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "reverse", targetScore: 9.0 }),
      });
      if (!res.ok) throw new Error(`Reverse stress HTTP ${res.status}`);
      const json = (await res.json()) as StressLabResult;
      if (json.reverseStress?.recommendedShocks) {
        setShocks(json.reverseStress.recommendedShocks);
      }
      setResult(json);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Reverse stress failed.");
    } finally {
      setLoading(false);
    }
  }

  function handleReset() {
    const zero = { ...DEFAULT_STRESS_SHOCKS };
    setShocks(zero);
    void runShocks(zero);
  }

  const compositeDelta = result.stressed.compositeScore - result.baseline.compositeScore;

  return (
    <Card id="stress-lab" data-testid="stress-lab-panel" className="scroll-mt-24">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sliders className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Interactive Stress Lab &amp; Reverse Stress Test</span>
            </CardTitle>
            <CardDescription className="mt-1">
              Push credit spreads, VIX, 10Y yields, oil, unemployment, or equity/CAPE valuations to
              recompute Composite Risk, Core Score, Near-Term, and Medium-Term odds in code.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReset}
              disabled={loading}
              data-testid="stress-reset-btn"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Shocks</span>
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleReverseStress}
              disabled={loading}
              data-testid="reverse-stress-btn"
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Find breaking point (&gt; 9.0)</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {result.reverseStress ? (
          <div
            role="status"
            data-testid="reverse-stress-summary"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs"
          >
            <span className="flex items-center gap-2 font-medium">
              <Sparkles className="h-4 w-4 text-amber-400" aria-hidden="true" />
              {result.reverseStress.summary}
            </span>
            <Badge variant="danger" className="font-mono tabular-nums">
              Achieved {result.reverseStress.achievedScore.toFixed(2)} / 10
            </Badge>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-xs">
            {errorMsg}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: 6 Shock Sliders */}
          <div className="space-y-3 lg:col-span-5">
            {SLIDER_DEFS.map((s) => {
              const val = shocks[s.key];
              return (
                <div key={s.key} className="bg-muted/30 rounded-lg border px-3 py-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <label htmlFor={`slider-${s.key}`} className="font-medium">
                      {s.label}
                    </label>
                    <span
                      data-testid={`stress-val-${s.key}`}
                      className={`font-mono font-semibold tabular-nums ${
                        val !== 0 ? "text-amber-400" : "text-muted-foreground"
                      }`}
                    >
                      {s.format(val)}
                    </span>
                  </div>
                  <input
                    id={`slider-${s.key}`}
                    data-testid={`stress-slider-${s.key}`}
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={val}
                    onChange={(e) => handleSliderChange(s.key, Number(e.target.value))}
                    className="accent-primary h-1.5 w-full cursor-pointer"
                  />
                </div>
              );
            })}
          </div>

          {/* Right: Live Shocked Output */}
          <div className="space-y-4 lg:col-span-7">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="bg-muted/25 rounded-lg border p-3">
                <div className="text-muted-foreground text-xs">Baseline Composite Risk</div>
                <div className="mt-1 flex items-center gap-2">
                  <span
                    data-testid="stress-baseline-score"
                    className="font-mono text-2xl font-bold tabular-nums"
                  >
                    {result.baseline.compositeScore.toFixed(2)}
                  </span>
                  <RiskBandBadge band={result.baseline.bandLabel as RiskBandName} />
                </div>
                <div className="text-muted-foreground mt-1 font-mono text-[11px] tabular-nums">
                  Core Score: {result.baseline.coreScore.toFixed(2)} / 10
                </div>
              </div>

              <div className="bg-muted/25 border-primary/40 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground text-xs">Stressed Composite Risk</span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      compositeDelta > 0.05
                        ? "text-rose-400"
                        : compositeDelta < -0.05
                          ? "text-emerald-400"
                          : "text-muted-foreground"
                    }`}
                  >
                    {compositeDelta >= 0 ? "+" : ""}
                    {compositeDelta.toFixed(2)} pts
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span
                    data-testid="stress-stressed-score"
                    className="font-mono text-2xl font-bold tabular-nums"
                  >
                    {result.stressed.compositeScore.toFixed(2)}
                  </span>
                  <RiskBandBadge band={result.stressed.bandLabel as RiskBandName} />
                </div>
                <div className="text-muted-foreground mt-1 font-mono text-[11px] tabular-nums">
                  Stressed Core: {result.stressed.coreScore.toFixed(2)} / 10
                </div>
              </div>
            </div>

            {/* Near-Term & Medium-Term Probability Shifts */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="bg-muted/20 rounded-lg border p-3">
                <div className="mb-2 text-xs font-semibold">Near-Term (1–3M) Shift</div>
                <div className="space-y-1.5 text-xs">
                  {result.stressed.nearTerm.map((st, idx) => {
                    const baseProb =
                      result.baseline.nearTerm[idx]?.probabilityPct ?? st.probabilityPct;
                    const diff = Math.round((st.probabilityPct - baseProb) * 10) / 10;
                    return (
                      <div key={st.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {st.id}. {st.name}
                        </span>
                        <span className="font-mono tabular-nums">
                          <span className="font-semibold">{st.probabilityPct.toFixed(1)}%</span>
                          {Math.abs(diff) >= 0.1 ? (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                diff > 0 ? "text-amber-400" : "text-sky-400"
                              }`}
                            >
                              ({diff > 0 ? "+" : ""}
                              {diff.toFixed(1)})
                            </span>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-muted/20 rounded-lg border p-3">
                <div className="mb-2 text-xs font-semibold">Medium-Term (6–12M) Shift</div>
                <div className="space-y-1.5 text-xs">
                  {result.stressed.mediumTerm.map((st, idx) => {
                    const baseProb =
                      result.baseline.mediumTerm[idx]?.probabilityPct ?? st.probabilityPct;
                    const diff = Math.round((st.probabilityPct - baseProb) * 10) / 10;
                    return (
                      <div key={st.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{st.name}</span>
                        <span className="font-mono tabular-nums">
                          <span className="font-semibold">{st.probabilityPct.toFixed(1)}%</span>
                          {Math.abs(diff) >= 0.1 ? (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                diff > 0 ? "text-amber-400" : "text-sky-400"
                              }`}
                            >
                              ({diff > 0 ? "+" : ""}
                              {diff.toFixed(1)})
                            </span>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Category Movers */}
            <div className="bg-muted/20 rounded-lg border p-3">
              <div className="mb-2 text-xs font-semibold">Top Category Drivers Under Shock</div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {result.stressed.topCategoryMovers.slice(0, 6).map((m) => (
                  <div
                    key={m.category}
                    className="bg-card flex items-center justify-between rounded border px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate">{m.category}</span>
                    <span className="font-mono tabular-nums">
                      {m.baselineScore.toFixed(1)} &rarr;{" "}
                      <span className="font-semibold">{m.stressedScore.toFixed(1)}</span>
                      {Math.abs(m.delta) >= 0.05 ? (
                        <span
                          className={`ml-1 text-[10px] ${
                            m.delta > 0 ? "text-rose-400" : "text-emerald-400"
                          }`}
                        >
                          ({m.delta > 0 ? "+" : ""}
                          {m.delta.toFixed(1)})
                        </span>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
