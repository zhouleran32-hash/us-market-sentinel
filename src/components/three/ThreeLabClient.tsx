"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAsOf, formatNumber } from "@/lib/format";
import { buildDefaultPayoffSurfacePreset } from "@/lib/three/payoff-preset";
import { buildOptionSurfaceScene } from "@/lib/three/option-surface";
import type { ThreeLabPayload } from "@/lib/three/store";
import type {
  AnyThreeSceneData,
  LandscapeAxisMode,
  SceneSourceTag,
  ThreeSceneId,
} from "@/lib/three/types";
import { summarizeThreeDLabPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

const LazyThreeSceneViewport = dynamic(() => import("@/components/three/ThreeSceneViewport"), {
  ssr: false,
  loading: () => (
    <div className="border-border bg-muted/20 flex h-[430px] items-center justify-center rounded-xl border text-[15px] text-slate-700 dark:text-slate-300">
      Loading lazy-loaded 3D viewport...
    </div>
  ),
});

interface ThreeLabClientProps {
  initialData: ThreeLabPayload;
  timezone: DisplayTimezone;
}

function SourceTagBadge({ tag }: { tag: SceneSourceTag }) {
  if (tag === "MARKET") {
    return <Badge variant="success">MARKET · Observed data</Badge>;
  }
  if (tag === "MODEL") {
    return <Badge variant="info">MODEL · Computed surface</Badge>;
  }
  return <Badge variant="warning">MARKET + MODEL</Badge>;
}

export function ThreeLabClient({ initialData, timezone }: ThreeLabClientProps) {
  const [data, setData] = useState<ThreeLabPayload>(initialData);
  const [activeId, setActiveId] = useState<ThreeSceneId>("crash-landscape");
  const [loadingScene, setLoadingScene] = useState(false);

  // Scene-specific interactive controls
  const [axisMode, setAxisMode] = useState<LandscapeAxisMode>(initialData.scene1.axisMode);
  const [ivSymbol, setIvSymbol] = useState<"SPY" | "QQQ">(initialData.scene2.symbol);
  const [showYieldPca, setShowYieldPca] = useState(true);
  const [pathSource, setPathSource] = useState<"montecarlo" | "analogs">(
    initialData.scene4.pathSource
  );
  const [ivShiftPct, setIvShiftPct] = useState(initialData.scene7.ivShiftPct);
  const [ratePct, setRatePct] = useState(initialData.scene7.riskFreeRatePct);

  const liveScene7 = useMemo(() => {
    const preset = buildDefaultPayoffSurfacePreset(data.scene7.spotPrice);
    return buildOptionSurfaceScene({
      symbol: preset.symbol,
      strategyLabel: preset.label,
      spotPrice: preset.spotPrice,
      underlyingShares: preset.underlyingShares,
      legs: preset.legs,
      ivShiftPct,
      riskFreeRatePct: ratePct,
      asOfDate: data.scene7.asOfDate,
    });
  }, [data.scene7.asOfDate, data.scene7.spotPrice, ivShiftPct, ratePct]);

  const allScenes: AnyThreeSceneData[] = useMemo(
    () => [
      data.scene1,
      data.scene2,
      data.scene3,
      data.scene4,
      data.scene5,
      data.scene6,
      liveScene7,
    ],
    [data.scene1, data.scene2, data.scene3, data.scene4, data.scene5, data.scene6, liveScene7]
  );

  const activeScene = allScenes.find((s) => s.id === activeId) ?? data.scene1;

  const updateLandscapeAxis = async (nextAxis: LandscapeAxisMode) => {
    setAxisMode(nextAxis);
    setLoadingScene(true);
    try {
      const res = await fetch(
        `/api/3d-lab?scene=crash-landscape&axisMode=${encodeURIComponent(nextAxis)}`
      );
      if (res.ok) {
        const json = (await res.json()) as { scene1?: ThreeLabPayload["scene1"] };
        if (json.scene1) setData((prev) => ({ ...prev, scene1: json.scene1! }));
      }
    } finally {
      setLoadingScene(false);
    }
  };

  const updateIvSymbol = async (nextSym: "SPY" | "QQQ") => {
    setIvSymbol(nextSym);
    setLoadingScene(true);
    try {
      const res = await fetch(
        `/api/3d-lab?scene=iv-surface&ivSymbol=${encodeURIComponent(nextSym)}`
      );
      if (res.ok) {
        const json = (await res.json()) as { scene2?: ThreeLabPayload["scene2"] };
        if (json.scene2) setData((prev) => ({ ...prev, scene2: json.scene2! }));
      }
    } finally {
      setLoadingScene(false);
    }
  };

  const updatePathSource = async (nextSource: "montecarlo" | "analogs") => {
    setPathSource(nextSource);
    setLoadingScene(true);
    try {
      const res = await fetch(
        `/api/3d-lab?scene=path-cloud&pathSource=${encodeURIComponent(nextSource)}`
      );
      if (res.ok) {
        const json = (await res.json()) as { scene4?: ThreeLabPayload["scene4"] };
        if (json.scene4) setData((prev) => ({ ...prev, scene4: json.scene4! }));
      }
    } finally {
      setLoadingScene(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeaderSummary
        title="3D Lab"
        subtitle="Lazy-loaded WebGL surfaces built from observed market series, options chains, and scenario densities — with interactive 2D fallbacks."
        todaySummary={summarizeThreeDLabPage({
          sceneCount: allScenes.length,
          activeSceneTitle: activeScene.title,
          activeSourceTag: activeScene.sourceTag,
        })}
        badges={
          <>
            <Badge variant="outline">7 Interactive Scenes</Badge>
            <Badge variant="outline">Mode: {data.mode}</Badge>
          </>
        }
      />

      {/* Priority Order Scene Picker Tabs */}
      <Card>
        <CardContent className="pt-5">
          <div className="mb-2 text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Select Scene (Priority Order 1 to 7)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {allScenes.map((scene) => {
              const isSelected = scene.id === activeId;
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-testid={`scene-tab-${scene.id}`}
                  onClick={() => setActiveId(scene.id)}
                  className={`rounded-lg border px-3 py-2.5 text-left transition ${
                    isSelected
                      ? "border-primary bg-primary/12 text-foreground ring-primary ring-1"
                      : "border-border bg-card hover:bg-muted/40"
                  }`}
                >
                  <div className="text-[11px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
                    Scene {scene.order} · {scene.sourceTag}
                  </div>
                  <div className="mt-0.5 text-[14px] leading-snug font-semibold">{scene.title}</div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Active Scene Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Scene {activeScene.order} of 7
          </div>
          <CardTitle className="mt-1 text-[22px] leading-[1.25] font-semibold text-balance">
            {activeScene.title}
          </CardTitle>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <SourceTagBadge tag={activeScene.sourceTag} />
            <Badge variant="outline">Data as of {formatAsOf(activeScene.asOfDate, timezone)}</Badge>
            {loadingScene ? <Badge variant="warning">Updating...</Badge> : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <p className="max-w-[70ch] text-[15px] leading-relaxed text-pretty text-slate-800 dark:text-slate-200">
            <strong>What you are looking at:</strong> {activeScene.whatYouSee}
          </p>

          {/* Scene-Specific Parameter / Toggle Strip */}
          {activeScene.id === "crash-landscape" ? (
            <div className="border-border/80 bg-muted/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">Regime Axes:</span>
                {(
                  [
                    ["baa_vix", "Baa Spread × VIX"],
                    ["cape_vix", "CAPE × VIX"],
                    ["curve_baa", "10Y−2Y Slope × Baa Spread"],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updateLandscapeAxis(val)}
                    className={`rounded-md border px-3 py-1 text-[13px] font-medium ${
                      axisMode === val
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300">
                Supported cells: {activeScene.unmaskedCount} · Masked (&lt;15 obs):{" "}
                {activeScene.maskedCount}
              </span>
            </div>
          ) : null}

          {activeScene.id === "iv-surface" ? (
            <div className="border-border/80 bg-muted/25 grid grid-cols-1 items-start gap-4 rounded-lg border p-4 lg:grid-cols-[auto_minmax(0,1fr)]">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-semibold">Underlying:</span>
                {(["SPY", "QQQ"] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => updateIvSymbol(sym)}
                    className={`rounded-md border px-3 py-1 font-mono text-[13px] font-semibold ${
                      ivSymbol === sym
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 text-[14px] sm:grid-cols-4">
                <div>
                  <div className="text-[12px] text-slate-600 dark:text-slate-300">
                    25-Delta Skew
                  </div>
                  <div className="font-semibold tabular-nums">
                    {activeScene.skew25DeltaPct !== null
                      ? `${activeScene.skew25DeltaPct >= 0 ? "+" : ""}${activeScene.skew25DeltaPct}%`
                      : "N/A"}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-slate-600 dark:text-slate-300">Term Slope</div>
                  <div className="font-semibold tabular-nums">
                    {activeScene.termSlopePct !== null
                      ? `${activeScene.termSlopePct >= 0 ? "+" : ""}${activeScene.termSlopePct}%`
                      : "N/A"}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-slate-600 dark:text-slate-300">Skew Alert</div>
                  <div className="font-semibold">
                    {activeScene.skewSteepening ? "Steepening" : "Normal"}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-slate-600 dark:text-slate-300">
                    Daily Snapshots
                  </div>
                  <div className="font-semibold tabular-nums">
                    {activeScene.historyFrames.length} stored
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {activeScene.id === "yield-curve" ? (
            <div className="border-border/80 bg-muted/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]">
              <div>
                <strong>10Y − 2Y Spread: </strong>
                <span className="font-semibold tabular-nums">
                  {activeScene.latestSpread10y2yPct !== null
                    ? `${activeScene.latestSpread10y2yPct >= 0 ? "+" : ""}${activeScene.latestSpread10y2yPct.toFixed(2)}%`
                    : "N/A"}
                </span>{" "}
                · {activeScene.invertedDateIndices.length} inverted dates in 5-year window
              </div>
              <button
                type="button"
                onClick={() => setShowYieldPca((v) => !v)}
                className="border-border bg-background hover:bg-muted rounded-md border px-3 py-1 text-[13px] font-medium"
              >
                {showYieldPca ? "Hide PCA Factors" : "Show PCA Factors (Level / Slope / Curvature)"}
              </button>
            </div>
          ) : null}

          {activeScene.id === "path-cloud" ? (
            <div className="border-border/80 bg-muted/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]">
              <div className="flex items-center gap-2">
                <span className="font-semibold">Path Engine:</span>
                {(
                  [
                    ["montecarlo", "Two-Regime Monte Carlo"],
                    ["analogs", "Historical Analog Paths"],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updatePathSource(val)}
                    className={`rounded-md border px-3 py-1 text-[13px] font-medium ${
                      pathSource === val
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <span className="text-[13px] text-slate-700 dark:text-slate-300">
                Translucent red planes mark −10%, −20%, and −30% levels
              </span>
            </div>
          ) : null}

          {activeScene.id === "option-surface" ? (
            <div className="border-border/80 bg-muted/25 grid grid-cols-1 gap-4 rounded-lg border p-4 md:grid-cols-3">
              <div>
                <div className="flex justify-between text-[13px] font-medium">
                  <label htmlFor="three-iv-shift">Implied Volatility Adjustment</label>
                  <span className="tabular-nums">
                    {ivShiftPct >= 0 ? "+" : ""}
                    {ivShiftPct}%
                  </span>
                </div>
                <input
                  id="three-iv-shift"
                  type="range"
                  min={-10}
                  max={25}
                  step={1}
                  value={ivShiftPct}
                  onChange={(e) => setIvShiftPct(Number(e.target.value))}
                  className="accent-primary mt-1.5 w-full"
                />
              </div>
              <div>
                <div className="flex justify-between text-[13px] font-medium">
                  <label htmlFor="three-rate">Risk-Free Interest Rate</label>
                  <span className="tabular-nums">{ratePct.toFixed(1)}%</span>
                </div>
                <input
                  id="three-rate"
                  type="range"
                  min={0}
                  max={10}
                  step={0.2}
                  value={ratePct}
                  onChange={(e) => setRatePct(Number(e.target.value))}
                  className="accent-primary mt-1.5 w-full"
                />
              </div>
              <div className="flex items-center justify-end">
                <Link
                  href="/opportunities"
                  className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 rounded-lg border px-3 py-2 text-[13px] font-semibold"
                >
                  Customize Legs in Payoff Lab →
                </Link>
              </div>
            </div>
          ) : null}

          {/* Lazy-loaded Interactive 3D Viewport (with automatic 2D Heatmap Fallback) */}
          <LazyThreeSceneViewport scene={activeScene} />

          {/* Companion Readouts: Yield PCA Factors / Market Coupling Eigen Spectrum / Phase Analog Trails */}
          {activeScene.id === "yield-curve" && showYieldPca && activeScene.pcaFactors.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-3">
              {activeScene.pcaFactors.map((factor) => (
                <div key={factor.name} className="border-border/80 bg-card rounded-lg border p-3.5">
                  <div className="text-[14px] font-semibold">
                    {factor.name} ({factor.varianceExplainedPct}% variance)
                  </div>
                  <div className="mt-2 h-[140px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={factor.loadings}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                        <XAxis dataKey="tenorLabel" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} width={34} />
                        <Tooltip />
                        <Bar
                          dataKey="weight"
                          fill="#2563eb"
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {activeScene.id === "market-coupling" && activeScene.eigenSpectrum.length > 0 ? (
            <div className="border-border/80 bg-card rounded-lg border p-4">
              <div className="mb-2 text-[15px] font-semibold">
                Correlation Eigenvalue Spectrum vs Marchenko-Pastur Cutoff (λ+ ={" "}
                {formatNumber(activeScene.eigenSpectrum[0]?.mpUpper, { decimals: 2 })})
              </div>
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activeScene.eigenSpectrum}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="rank" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar
                      dataKey="eigenvalue"
                      name="Eigenvalue"
                      fill="#0ea5e9"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {activeScene.notes && activeScene.notes.length > 0 ? (
            <div className="border-border/70 bg-muted/20 space-y-1 rounded-lg border px-4 py-3 text-[14px] text-slate-700 dark:text-slate-300">
              {activeScene.notes.map((n) => (
                <div key={n}>{n}</div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
