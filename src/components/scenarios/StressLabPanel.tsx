"use client";

import * as React from "react";
import { Flame, RotateCcw, Sliders, Sparkles } from "lucide-react";
import { RiskBandBadge } from "@/components/risk/RiskBandBadge";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_STRESS_SHOCKS } from "@/config/scenarios";
import {
  formatBasisPoints,
  formatNumber,
  formatPercent,
  formatScore,
  formatScorePoints,
} from "@/lib/format";
import type { RiskBandName } from "@/lib/risk/scoring";
import type { StressLabResult, StressShockInput } from "@/lib/scenarios/types";

interface SliderDef {
  key: keyof StressShockInput;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const SLIDER_DEFS: SliderDef[] = [
  {
    key: "hyOasDeltaBps",
    label: "High-yield credit spread shock",
    min: -100,
    max: 550,
    step: 10,
    format: (v) => formatBasisPoints(v, { signed: true }),
  },
  {
    key: "vixDeltaPts",
    label: "VIX volatility shock",
    min: -10,
    max: 50,
    step: 1,
    format: (v) => `${formatNumber(v, { decimals: 0, signed: true })} volatility points`,
  },
  {
    key: "yield10yDeltaBps",
    label: "10-year Treasury yield shock",
    min: -200,
    max: 250,
    step: 10,
    format: (v) => formatBasisPoints(v, { signed: true }),
  },
  {
    key: "oilDeltaPct",
    label: "Crude oil shock",
    min: -50,
    max: 120,
    step: 5,
    format: (v) => formatPercent(v, { decimals: 0, signed: true }),
  },
  {
    key: "unrateDeltaPp",
    label: "Unemployment rate shock",
    min: -1.0,
    max: 3.5,
    step: 0.1,
    format: (v) => `${formatNumber(v, { decimals: 1, signed: true })} percentage points`,
  },
  {
    key: "capeShockPct",
    label: "Equities and CAPE valuation shock",
    min: -35,
    max: 20,
    step: 1,
    format: (v) => formatPercent(v, { decimals: 0, signed: true }),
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

  const isRisingRisk = compositeDelta > 0.05;
  const isFallingRisk = compositeDelta < -0.05;

  return (
    <Card id="stress-lab" data-testid="stress-lab-panel" className="min-w-0 scroll-mt-24">
      <CardHeader className="pb-4">
        <div className="space-y-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg leading-snug font-semibold text-balance">
              <Sliders className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Interactive Stress Lab and Reverse Stress Test</span>
            </CardTitle>
            <CardDescription className="prose-measure mt-1.5 text-sm leading-relaxed text-pretty">
              Adjust market and macro shocks to recompute the composite risk score, core score, and
              crash scenario probabilities.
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
              <span>Reset shocks</span>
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

      <CardContent className="space-y-5">
        {result.reverseStress ? (
          <div
            role="status"
            data-testid="reverse-stress-summary"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-sm"
          >
            <span className="text-foreground flex items-center gap-2 font-medium">
              <Sparkles
                className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                aria-hidden="true"
              />
              {result.reverseStress.summary}
            </span>
            <Badge variant="warning" className="tabular-nums">
              Achieved {formatScore(result.reverseStress.achievedScore)} / 10
            </Badge>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-sm">
            {errorMsg}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: 6 Shock Sliders */}
          <div className="min-w-0 space-y-3 lg:col-span-5">
            {SLIDER_DEFS.map((s) => {
              const val = shocks[s.key];
              return (
                <div key={s.key} className="bg-muted/30 rounded-lg border px-3.5 py-3">
                  <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-sm">
                    <label htmlFor={`slider-${s.key}`} className="min-w-0 font-medium">
                      {s.label}
                    </label>
                    <span
                      data-testid={`stress-val-${s.key}`}
                      className={`font-semibold tabular-nums ${
                        val !== 0 ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"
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
                    className="accent-primary h-2 w-full cursor-pointer"
                  />
                </div>
              );
            })}
          </div>

          {/* Right: Live Shocked Output */}
          <div className="min-w-0 space-y-4 lg:col-span-7">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="bg-muted/25 rounded-lg border p-4">
                <div className="text-muted-foreground text-sm">Baseline composite risk</div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span
                    data-testid="stress-baseline-score"
                    className="text-3xl font-bold tabular-nums"
                  >
                    {formatScore(result.baseline.compositeScore)}
                  </span>
                </div>
                <div className="mt-2">
                  <RiskBandBadge band={result.baseline.bandLabel as RiskBandName} />
                </div>
                <div className="text-muted-foreground mt-2 text-xs tabular-nums">
                  Core score: {formatScore(result.baseline.coreScore)} out of 10
                </div>
              </div>

              <div className="bg-muted/25 border-primary/40 rounded-lg border p-4">
                <div className="text-muted-foreground text-sm">Stressed composite risk</div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span
                    data-testid="stress-stressed-score"
                    className="text-3xl font-bold tabular-nums"
                  >
                    {result.stressed.compositeScore.toFixed(2)}
                  </span>
                  <span
                    className={`text-sm font-semibold tabular-nums ${
                      isRisingRisk
                        ? "text-red-700 dark:text-red-300"
                        : isFallingRisk
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-muted-foreground"
                    }`}
                  >
                    {isRisingRisk ? "▲ " : isFallingRisk ? "▼ " : ""}
                    {formatScorePoints(compositeDelta, { signed: true })}
                    {isRisingRisk ? " (higher risk)" : isFallingRisk ? " (lower risk)" : ""}
                  </span>
                </div>
                <div className="mt-2">
                  <RiskBandBadge band={result.stressed.bandLabel as RiskBandName} />
                </div>
                <div className="text-muted-foreground mt-2 text-xs tabular-nums">
                  Stressed core: {formatScore(result.stressed.coreScore)} out of 10
                </div>
              </div>
            </div>

            {/* Near-Term & Medium-Term Probability Shifts */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="bg-muted/20 rounded-lg border p-4">
                <div className="mb-2.5 text-sm font-semibold">Near-term shift (1 to 3 months)</div>
                <div className="space-y-2 text-sm">
                  {result.stressed.nearTerm.map((st, idx) => {
                    const baseProb =
                      result.baseline.nearTerm[idx]?.probabilityPct ?? st.probabilityPct;
                    const diff = Math.round((st.probabilityPct - baseProb) * 10) / 10;
                    const deltaHigh = st.id !== "A" && st.id !== "B" ? diff > 0 : diff < 0;
                    return (
                      <div
                        key={st.id}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2"
                      >
                        <span className="truncate">
                          Scenario {st.id}: {st.name}
                        </span>
                        <span className="tabular-nums">
                          <span className="font-semibold">
                            {formatPercent(st.probabilityPct, { decimals: 1 })}
                          </span>
                          {Math.abs(diff) >= 0.1 ? (
                            <span
                              className={`ml-1.5 text-xs font-medium ${
                                deltaHigh
                                  ? "text-red-700 dark:text-red-300"
                                  : "text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              ({diff > 0 ? "▲ " : "▼ "}
                              {formatPercent(diff, { decimals: 1, signed: true })})
                            </span>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-muted/20 rounded-lg border p-4">
                <div className="mb-2.5 text-sm font-semibold">
                  Medium-term shift (6 to 12 months)
                </div>
                <div className="space-y-2 text-sm">
                  {result.stressed.mediumTerm.map((st, idx) => {
                    const baseProb =
                      result.baseline.mediumTerm[idx]?.probabilityPct ?? st.probabilityPct;
                    const diff = Math.round((st.probabilityPct - baseProb) * 10) / 10;
                    return (
                      <div
                        key={st.id}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2"
                      >
                        <span className="truncate">{st.name}</span>
                        <span className="tabular-nums">
                          <span className="font-semibold">
                            {formatPercent(st.probabilityPct, { decimals: 1 })}
                          </span>
                          {Math.abs(diff) >= 0.1 ? (
                            <span
                              className={`ml-1.5 text-xs font-medium ${
                                diff > 0
                                  ? "text-amber-800 dark:text-amber-300"
                                  : "text-sky-700 dark:text-sky-300"
                              }`}
                            >
                              ({formatPercent(diff, { decimals: 1, signed: true })})
                            </span>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <DetailsToggle label="Show top pillar movements and shock methodology">
              <div className="bg-muted/20 rounded-lg border p-4">
                <div className="mb-2.5 text-sm font-semibold">Top pillar changes under shock</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {result.stressed.topCategoryMovers.slice(0, 6).map((m) => (
                    <div
                      key={m.category}
                      className="bg-card grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 rounded border px-3 py-2 text-sm"
                    >
                      <span className="truncate">{m.category}</span>
                      <span className="tabular-nums">
                        {formatScore(m.baselineScore, { decimals: 1 })} to{" "}
                        <span className="font-semibold">
                          {formatScore(m.stressedScore, { decimals: 1 })}
                        </span>
                        {Math.abs(m.delta) >= 0.05 ? (
                          <span
                            className={`ml-1.5 text-xs font-medium ${
                              m.delta > 0
                                ? "text-red-700 dark:text-red-300"
                                : "text-emerald-700 dark:text-emerald-300"
                            }`}
                          >
                            ({m.delta > 0 ? "▲ higher risk " : "▼ lower risk "}
                            {formatNumber(Math.abs(m.delta), { decimals: 1 })})
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </DetailsToggle>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
