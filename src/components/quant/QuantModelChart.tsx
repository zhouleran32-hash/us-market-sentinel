"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { QuantCrashBand } from "@/lib/quant/store";
import type { QuantModelRunResult } from "@/lib/quant/types";

interface QuantModelChartProps {
  modelId: string;
  run: QuantModelRunResult;
  crashBands: QuantCrashBand[];
  companionTitle: string;
}

function getThresholdsForModel(
  modelId: string
): Array<{ y: number; label: string; color: string }> {
  if (modelId === "markov-regime") {
    return [
      { y: 25, label: "Watch 25%", color: "#d97706" },
      { y: 50, label: "Stress 50%", color: "#dc2626" },
    ];
  }
  if (modelId === "lppls") {
    return [
      { y: 25, label: "Watch 25%", color: "#d97706" },
      { y: 50, label: "Stress 50%", color: "#dc2626" },
    ];
  }
  if (modelId === "absorption-ratio") {
    return [
      { y: 0.5, label: "Watch +0.5σ", color: "#d97706" },
      { y: 1.0, label: "Stress +1.0σ", color: "#dc2626" },
    ];
  }
  if (modelId === "ou-mean-reversion") {
    return [
      { y: 1.5, label: "+1.5σ Watch", color: "#d97706" },
      { y: 2.0, label: "+2.0σ Stress", color: "#dc2626" },
    ];
  }
  if (modelId === "hurst-dfa") {
    return [{ y: 0.5, label: "Random Walk 0.50", color: "#0284c7" }];
  }
  if (modelId === "hawkes") {
    return [
      { y: 2, label: "Watch 2× μ", color: "#d97706" },
      { y: 4, label: "Stress 4× μ", color: "#dc2626" },
    ];
  }
  return [];
}

function findOverlappingBands(
  dates: string[],
  bands: QuantCrashBand[]
): Array<{ x1: string; x2: string; label: string }> {
  if (dates.length < 2) return [];
  const start = dates[0]!;
  const end = dates[dates.length - 1]!;
  const out: Array<{ x1: string; x2: string; label: string }> = [];

  for (const band of bands) {
    if (band.troughDate < start || band.peakDate > end) continue;
    const x1 = dates.find((d) => d >= band.peakDate) ?? start;
    let x2 = end;
    for (let i = dates.length - 1; i >= 0; i -= 1) {
      if (dates[i]! <= band.troughDate) {
        x2 = dates[i]!;
        break;
      }
    }
    if (x1 <= x2) {
      out.push({ x1, x2, label: band.label });
    }
  }
  return out;
}

export function QuantModelChart({
  modelId,
  run,
  crashBands,
  companionTitle,
}: QuantModelChartProps) {
  const historyDates = run.history.map((h) => h.date);
  const shadedBands = findOverlappingBands(historyDates, crashBands);
  const thresholds = getThresholdsForModel(modelId);
  const secondaryLabel =
    modelId === "gjr-garch"
      ? "VIX Implied (%)"
      : modelId === "lppls"
        ? "Negative Bubble (%)"
        : modelId === "absorption-ratio"
          ? "Standardized Shift (σ)"
          : modelId === "kalman-filter"
            ? "Trend Slope (%/mo)"
            : modelId === "hurst-dfa"
              ? "Alpha (|Returns|)"
              : "Secondary";

  const showSecondaryOnMain =
    modelId === "gjr-garch" || modelId === "lppls" || modelId === "hurst-dfa";

  return (
    <div className="space-y-6">
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-foreground text-[18px] font-semibold">
            Historical Model Trajectory & Shaded Crash Windows
          </h3>
          <span className="text-[13px] text-slate-600 dark:text-slate-300">
            Shaded red windows mark 15%+ historical S&P 500 drawdowns
          </span>
        </div>

        <div className="h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={run.history} margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 12 }}
                minTickGap={36}
                label={{
                  value: "Date (UTC)",
                  position: "insideBottom",
                  offset: -10,
                  fontSize: 12,
                }}
              />
              <YAxis
                tick={{ fontSize: 12 }}
                width={64}
                label={{
                  value: `${run.primary_metric_label} (${run.primary_metric_unit || "value"})`,
                  angle: -90,
                  position: "insideLeft",
                  style: { textAnchor: "middle", fontSize: 12 },
                }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--card)",
                  borderColor: "var(--border)",
                  fontSize: "13px",
                  borderRadius: "8px",
                }}
              />
              {shadedBands.map((b, i) => (
                <ReferenceArea
                  key={`${b.x1}-${i}`}
                  x1={b.x1}
                  x2={b.x2}
                  fill="#ef4444"
                  fillOpacity={0.14}
                />
              ))}
              {thresholds.map((t, idx) => (
                <ReferenceLine
                  key={t.label}
                  y={t.y}
                  stroke={t.color}
                  strokeDasharray="4 4"
                  label={{
                    value: t.label,
                    fill: t.color,
                    fontSize: 11,
                    position: idx % 2 === 0 ? "insideBottomLeft" : "insideTopRight",
                  }}
                />
              ))}
              <Line
                type="monotone"
                dataKey="value"
                name={`${run.primary_metric_label} (${run.primary_metric_unit || ""})`}
                stroke="#2563eb"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              {showSecondaryOnMain ? (
                <Line
                  type="monotone"
                  dataKey="secondary"
                  name={secondaryLabel}
                  stroke="#f59e0b"
                  strokeWidth={1.75}
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <CompanionVisual modelId={modelId} run={run} title={companionTitle} />
    </div>
  );
}

function CompanionVisual({
  modelId,
  run,
  title,
}: {
  modelId: string;
  run: QuantModelRunResult;
  title: string;
}) {
  const aux = run.aux_charts;

  if (modelId === "gjr-garch" && Array.isArray(aux.term_curve)) {
    const data = aux.term_curve as Array<{
      horizon_days: number;
      model_vol_pct: number;
      implied_vix_pct: number | null;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis
                dataKey="horizon_days"
                tickFormatter={(v) => `${v}d`}
                label={{
                  value: "Forecast Horizon (trading days)",
                  position: "insideBottom",
                  offset: -10,
                  fontSize: 12,
                }}
              />
              <YAxis
                unit="%"
                label={{
                  value: "Annualized Volatility (%)",
                  angle: -90,
                  position: "insideLeft",
                  style: { textAnchor: "middle", fontSize: 12 },
                }}
              />
              <Tooltip />
              <Bar
                dataKey="model_vol_pct"
                name="GJR-GARCH Forecast (%)"
                fill="#2563eb"
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
              >
                <LabelList
                  dataKey="model_vol_pct"
                  position="top"
                  formatter={(v) => `${v}%`}
                  fontSize={12}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (modelId === "markov-regime" && aux.transition_matrix_2) {
    const tm2 = aux.transition_matrix_2 as {
      labels: string[];
      matrix: number[][];
      durations_days: number[];
    };
    const tm3 = aux.transition_matrix_3 as
      | {
          labels: string[];
          matrix: number[][];
          ann_vols_pct: number[];
          current_probs_pct: number[];
        }
      | null
      | undefined;

    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="text-foreground mb-2 text-[14px] font-medium">
              2-State Regime Transition Probabilities (Row → Next 5-Day State)
            </p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[14px] tabular-nums">
                <thead>
                  <tr className="border-border border-b text-left text-slate-600 dark:text-slate-300">
                    <th className="py-2 pr-3">From \ To</th>
                    {tm2.labels.map((l) => (
                      <th key={l} className="px-3 py-2 text-right">
                        {l}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tm2.labels.map((rowLbl, rIdx) => (
                    <tr key={rowLbl} className="border-border/60 border-b">
                      <td className="py-2 pr-3 font-medium">{rowLbl}</td>
                      {tm2.matrix[rIdx]?.map((prob, cIdx) => (
                        <td
                          key={`${rowLbl}-${cIdx}`}
                          className="px-3 py-2 text-right font-semibold"
                          style={{
                            backgroundColor: `rgba(37, 99, 235, ${Math.min(0.32, prob * 0.32)})`,
                          }}
                        >
                          {(prob * 100).toFixed(1)}%
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {tm3 ? (
            <div>
              <p className="text-foreground mb-2 text-[14px] font-medium">
                3-State Model Comparison (Calm / Choppy / Crisis)
              </p>
              <div className="space-y-2">
                {tm3.labels.map((lbl, idx) => (
                  <div
                    key={lbl}
                    className="border-border/70 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border px-3 py-2 text-[14px]"
                  >
                    <div className="min-w-0">
                      <span className="text-foreground font-medium">{lbl}</span>
                      <span className="ml-2 text-slate-600 dark:text-slate-300">
                        ({tm3.ann_vols_pct[idx]?.toFixed(1)}% annualized volatility)
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {tm3.current_probs_pct[idx]?.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (modelId === "lppls") {
    const tcBins = (aux.tc_histogram ?? []) as Array<{ bucket: string; count: number }>;
    const overlay = (aux.best_fit_overlay ?? []) as Array<{
      date: string;
      actual_price: number;
      fitted_price: number;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-foreground mb-2 text-[14px] font-medium">
              Qualifying Windows Critical Time Horizon (t_c)
            </p>
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tcBins} margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                  <XAxis
                    dataKey="bucket"
                    label={{
                      value: "Horizon ahead of today",
                      position: "insideBottom",
                      offset: -10,
                      fontSize: 12,
                    }}
                  />
                  <YAxis
                    allowDecimals={false}
                    label={{
                      value: "Windows",
                      angle: -90,
                      position: "insideLeft",
                      style: { fontSize: 12 },
                    }}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="count"
                    name="Qualifying Fits"
                    fill="#d97706"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  >
                    <LabelList dataKey="count" position="top" fontSize={12} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {overlay.length > 0 ? (
            <div>
              <p className="text-foreground mb-2 text-[14px] font-medium">
                Best-Fit LPPLS Curve vs Actual S&P 500
              </p>
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={overlay} margin={{ top: 10, right: 16, bottom: 20, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="date" minTickGap={30} tick={{ fontSize: 11 }} />
                    <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="actual_price"
                      name="Actual S&P 500"
                      stroke="#64748b"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="fitted_price"
                      name="LPPLS Fit"
                      stroke="#dc2626"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="border-border/70 bg-muted/20 flex items-center rounded-lg border p-4 text-[14px] text-slate-700 dark:text-slate-300">
              No active super-exponential positive-bubble window satisfies the Sornette damping
              filter today.
            </div>
          )}
        </div>
      </div>
    );
  }

  if (modelId === "critical-slowing" && Array.isArray(aux.series_breakdown)) {
    const rows = aux.series_breakdown as Array<{
      name: string;
      rho1: number | null;
      tau_relax_days: number | null;
      skewness: number | null;
      kendall_tau: number | null;
      kendall_p: number | null;
      is_trending: boolean;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[14px] tabular-nums">
            <thead>
              <tr className="border-border border-b text-left text-slate-600 dark:text-slate-300">
                <th className="py-2 pr-4">Observable Series</th>
                <th className="px-3 py-2 text-right">AR(1) rho_1</th>
                <th className="px-3 py-2 text-right">Relaxation τ</th>
                <th className="px-3 py-2 text-right">Skewness</th>
                <th className="px-3 py-2 text-right">Kendall tau</th>
                <th className="px-3 py-2 text-right">p-value</th>
                <th className="py-2 pl-3 text-right">Slowing Trend</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className="border-border/60 border-b">
                  <td className="py-2.5 pr-4 font-medium">{r.name}</td>
                  <td className="px-3 py-2.5 text-right">{r.rho1?.toFixed(3) ?? "N/A"}</td>
                  <td className="px-3 py-2.5 text-right">
                    {r.tau_relax_days ? `${r.tau_relax_days} days` : "N/A"}
                  </td>
                  <td className="px-3 py-2.5 text-right">{r.skewness?.toFixed(2) ?? "N/A"}</td>
                  <td className="px-3 py-2.5 text-right">{r.kendall_tau?.toFixed(3) ?? "N/A"}</td>
                  <td className="px-3 py-2.5 text-right">{r.kendall_p?.toFixed(4) ?? "N/A"}</td>
                  <td className="py-2.5 pl-3 text-right font-semibold">
                    {r.is_trending ? "Trending up" : "Flat / Falling"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (modelId === "absorption-ratio" && Array.isArray(aux.sector_loadings)) {
    const loadings = aux.sector_loadings as Array<{
      ticker: string;
      name: string;
      loading: number;
    }>;
    const spectrum = (aux.eigenvalue_spectrum ?? []) as Array<{
      rank: number;
      eigenvalue: number;
      outside_mp_noise: boolean;
      mp_upper: number;
    }>;
    const mpUpper = typeof aux.mp_upper === "number" ? aux.mp_upper : null;

    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-foreground mb-2 text-[14px] font-medium">
              Sector Correlation Eigenvalues vs Marchenko-Pastur Cutoff
            </p>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={spectrum} margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                  <XAxis
                    dataKey="rank"
                    label={{
                      value: "Eigenvalue Rank",
                      position: "insideBottom",
                      offset: -10,
                      fontSize: 12,
                    }}
                  />
                  <YAxis
                    label={{
                      value: "Eigenvalue λ",
                      angle: -90,
                      position: "insideLeft",
                      style: { fontSize: 12 },
                    }}
                  />
                  <Tooltip />
                  {mpUpper !== null ? (
                    <ReferenceLine
                      y={mpUpper}
                      stroke="#dc2626"
                      strokeDasharray="4 4"
                      label={{
                        value: `MP λ+ = ${mpUpper}`,
                        fill: "#dc2626",
                        fontSize: 11,
                        position: "insideTopRight",
                      }}
                    />
                  ) : null}
                  <Bar
                    dataKey="eigenvalue"
                    name="Eigenvalue"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  >
                    {spectrum.map((entry) => (
                      <Cell
                        key={entry.rank}
                        fill={entry.outside_mp_noise ? "#2563eb" : "#94a3b8"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div>
            <p className="text-foreground mb-2 text-[14px] font-medium">
              First Principal Factor Loadings (Sorted by Magnitude)
            </p>
            <div className="h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={loadings}
                  layout="vertical"
                  margin={{ top: 4, right: 36, bottom: 4, left: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                  <XAxis type="number" domain={[0, "auto"]} tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={168}
                    interval={0}
                    tick={{ fontSize: 12 }}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="loading"
                    name="PC1 Loading"
                    fill="#0ea5e9"
                    radius={[0, 6, 6, 0]}
                    isAnimationActive={false}
                  >
                    <LabelList dataKey="loading" position="right" fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (modelId === "evt-pot" && Array.isArray(aux.tail_comparison)) {
    const tailComp = aux.tail_comparison as Array<{
      level: string;
      pareto_pct: number;
      gaussian_pct: number;
    }>;
    const retPeriods = (aux.return_periods ?? []) as Array<{
      drop_pct: number;
      expected_years: number;
      expected_days: number;
    }>;
    const stability = (aux.threshold_stability ?? []) as Array<{
      quantile_pct: number;
      xi: number;
    }>;

    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-foreground mb-2 text-[14px] font-medium">
              Generalized Pareto Tail Loss vs Gaussian Bell-Curve Assumption
            </p>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={tailComp} margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                  <XAxis dataKey="level" tick={{ fontSize: 12 }} />
                  <YAxis unit="%" tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="pareto_pct"
                    name="Pareto Tail (%)"
                    fill="#dc2626"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="gaussian_pct"
                    name="Gaussian (%)"
                    fill="#64748b"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-foreground mb-2 text-[14px] font-medium">
                Estimated Single-Day Crash Return Periods
              </p>
              <div className="space-y-2 text-[14px]">
                {retPeriods.map((r) => (
                  <div
                    key={r.drop_pct}
                    className="border-border/70 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 rounded-lg border px-3 py-2"
                  >
                    <span>Single-day drop of −{r.drop_pct}% or worse</span>
                    <span className="font-semibold tabular-nums">
                      Once every {r.expected_years} years ({r.expected_days.toLocaleString("en-US")}{" "}
                      days)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {stability.length > 0 ? (
              <div>
                <p className="text-foreground mb-2 text-[14px] font-medium">
                  Shape Parameter ξ Stability Across Quantiles
                </p>
                <div className="h-[130px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={stability} margin={{ top: 6, right: 16, bottom: 6, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis
                        dataKey="quantile_pct"
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11 }}
                      />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line
                        type="monotone"
                        dataKey="xi"
                        name="Tail Shape ξ"
                        stroke="#2563eb"
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (modelId === "kalman-filter" && Array.isArray(aux.trend_slope_series)) {
    const slopes = aux.trend_slope_series as Array<{ date: string; slope_monthly_pct: number }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={slopes} margin={{ top: 10, right: 20, bottom: 20, left: 6 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis dataKey="date" minTickGap={40} tick={{ fontSize: 12 }} />
              <YAxis unit="%/mo" tick={{ fontSize: 12 }} />
              <Tooltip />
              <ReferenceLine
                y={0}
                stroke="#dc2626"
                strokeDasharray="4 4"
                label={{ value: "Zero Trend", fill: "#dc2626", fontSize: 11 }}
              />
              <Line
                type="monotone"
                dataKey="slope_monthly_pct"
                name="Filtered S&P 500 Trend Slope (%/month)"
                stroke="#0284c7"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (modelId === "ou-mean-reversion" && Array.isArray(aux.window_comparison)) {
    const rows = aux.window_comparison as Array<{
      slug: string;
      label: string;
      current: number;
      mu_5y: number | null;
      half_life_5y_days: number | null;
      z_5y: number | null;
      mu_20y: number | null;
      half_life_20y_days: number | null;
      z_20y: number | null;
    }>;
    const funnel = (aux.conditional_funnel ?? []) as Array<{
      day: number;
      mean: number;
      upper_1s: number;
      lower_1s: number;
      upper_2s: number;
      lower_2s: number;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="space-y-6">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[14px] tabular-nums">
              <thead>
                <tr className="border-border border-b text-left text-slate-600 dark:text-slate-300">
                  <th className="py-2 pr-3">Gauge</th>
                  <th className="px-3 py-2 text-right">Current</th>
                  <th className="px-3 py-2 text-right">5-Year Anchor μ</th>
                  <th className="px-3 py-2 text-right">5Y Half-Life</th>
                  <th className="px-3 py-2 text-right">5Y z-score</th>
                  <th className="px-3 py-2 text-right">20-Year Anchor μ</th>
                  <th className="px-3 py-2 text-right">20Y Half-Life</th>
                  <th className="py-2 pl-3 text-right">20Y z-score</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.slug} className="border-border/60 border-b">
                    <td className="py-2.5 pr-3 font-medium">{r.label}</td>
                    <td className="px-3 py-2.5 text-right">{r.current.toFixed(3)}</td>
                    <td className="px-3 py-2.5 text-right">{r.mu_5y?.toFixed(3) ?? "N/A"}</td>
                    <td className="px-3 py-2.5 text-right">
                      {r.half_life_5y_days ? `${r.half_life_5y_days} days` : "N/A"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold">
                      {r.z_5y !== null ? `${r.z_5y >= 0 ? "+" : ""}${r.z_5y.toFixed(2)}σ` : "N/A"}
                    </td>
                    <td className="px-3 py-2.5 text-right">{r.mu_20y?.toFixed(3) ?? "N/A"}</td>
                    <td className="px-3 py-2.5 text-right">
                      {r.half_life_20y_days ? `${r.half_life_20y_days} days` : "N/A"}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-semibold">
                      {r.z_20y !== null
                        ? `${r.z_20y >= 0 ? "+" : ""}${r.z_20y.toFixed(2)}σ`
                        : "N/A"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {funnel.length > 0 ? (
            <div>
              <p className="text-foreground mb-2 text-[14px] font-medium">
                Conditional Equilibrium Reversion Path & ±1σ / ±2σ Forecast Bands
              </p>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={funnel} margin={{ top: 10, right: 20, bottom: 20, left: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="day" tickFormatter={(d) => `+${d}d`} />
                    <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="mean"
                      name="Expected Mean Path"
                      stroke="#2563eb"
                      strokeWidth={2.2}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="upper_1s"
                      name="+1σ Band"
                      stroke="#d97706"
                      strokeDasharray="4 4"
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="lower_1s"
                      name="-1σ Band"
                      stroke="#16a34a"
                      strokeDasharray="4 4"
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (modelId === "hurst-dfa" && Array.isArray(aux.scaling_curve)) {
    const curve = aux.scaling_curve as Array<{
      box_days: number;
      fluct_returns: number;
      fluct_abs_returns: number | null;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={curve} margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis
                dataKey="box_days"
                tickFormatter={(d) => `${d}d`}
                label={{
                  value: "Box Scale n (trading days)",
                  position: "insideBottom",
                  offset: -10,
                  fontSize: 12,
                }}
              />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Line
                type="monotone"
                dataKey="fluct_returns"
                name="Returns Fluctuation F(n)"
                stroke="#2563eb"
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="fluct_abs_returns"
                name="Volatility |Returns| F(n)"
                stroke="#f59e0b"
                strokeWidth={2}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (modelId === "hawkes" && Array.isArray(aux.rolling_branching_ratio)) {
    const roll = aux.rolling_branching_ratio as Array<{
      date: string;
      branching_ratio: number;
      baseline_mu: number;
    }>;
    return (
      <div className="border-border bg-card rounded-xl border p-5 sm:p-6">
        <h3 className="text-foreground mb-4 text-[18px] font-semibold">{title}</h3>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={roll} margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis dataKey="date" minTickGap={40} tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 1]} tick={{ fontSize: 12 }} />
              <Tooltip />
              <ReferenceLine
                y={0.8}
                stroke="#dc2626"
                strokeDasharray="4 4"
                label={{ value: "Critical Contagion 0.80", fill: "#dc2626", fontSize: 11 }}
              />
              <Line
                type="monotone"
                dataKey="branching_ratio"
                name="Branching Ratio n = α / β"
                stroke="#dc2626"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  return null;
}
