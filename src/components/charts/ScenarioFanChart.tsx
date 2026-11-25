"use client";

import * as React from "react";
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FanStepPoint } from "@/lib/scenarios/types";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

interface FanChartPoint {
  stepTd: number;
  label: string;
  outerRange: [number, number];
  innerRange: [number, number];
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

function FanTooltip({
  active,
  payload,
  symbol,
}: {
  active?: boolean;
  payload?: Array<{ payload: FanChartPoint }>;
  symbol: "SPX" | "QQQ";
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const fmt = (n: number) =>
    symbol === "SPX" ? Math.round(n).toLocaleString() : `$${n.toFixed(1)}`;

  return (
    <div className="bg-card/95 rounded-lg border p-2.5 text-xs shadow-lg backdrop-blur">
      <div className="mb-1 font-semibold">
        +{pt.stepTd} trading days ({pt.label})
      </div>
      <div className="space-y-0.5 font-mono tabular-nums">
        <div className="text-emerald-400">95th pct: {fmt(pt.p95)}</div>
        <div className="text-sky-400">75th pct: {fmt(pt.p75)}</div>
        <div className="text-foreground font-bold">50th (Median): {fmt(pt.p50)}</div>
        <div className="text-amber-400">25th pct: {fmt(pt.p25)}</div>
        <div className="text-rose-400">5th pct (Tail): {fmt(pt.p5)}</div>
      </div>
    </div>
  );
}

export function ScenarioFanChart({
  title,
  subtitle,
  points,
  symbol,
  currentPrice,
  accentHex = "#38bdf8",
  testId,
}: {
  title: string;
  subtitle: string;
  points: FanStepPoint[];
  symbol: "SPX" | "QQQ";
  currentPrice: number;
  accentHex?: string;
  testId?: string;
}) {
  const mounted = useIsMounted();

  const chartData: FanChartPoint[] = React.useMemo(() => {
    return points.map((p) => {
      const p5 = symbol === "SPX" ? p.spxP5 : p.qqqP5;
      const p25 = symbol === "SPX" ? p.spxP25 : p.qqqP25;
      const p50 = symbol === "SPX" ? p.spxP50 : p.qqqP50;
      const p75 = symbol === "SPX" ? p.spxP75 : p.qqqP75;
      const p95 = symbol === "SPX" ? p.spxP95 : p.qqqP95;
      return {
        stepTd: p.stepTd,
        label: p.horizonLabel,
        outerRange: [p5, p95],
        innerRange: [p25, p75],
        p5,
        p25,
        p50,
        p75,
        p95,
      };
    });
  }, [points, symbol]);

  const minBound = React.useMemo(() => {
    const mins = chartData.map((d) => d.p5);
    const lo = Math.min(...mins, currentPrice * 0.85);
    return Math.floor(lo * 0.96);
  }, [chartData, currentPrice]);

  const maxBound = React.useMemo(() => {
    const maxs = chartData.map((d) => d.p95);
    const hi = Math.max(...maxs, currentPrice * 1.12);
    return Math.ceil(hi * 1.03);
  }, [chartData, currentPrice]);

  const endPt = chartData.at(-1);

  return (
    <div data-testid={testId} className="bg-card rounded-xl border p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-muted-foreground text-xs">{subtitle}</p>
        </div>
        {endPt ? (
          <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
            <div className="text-muted-foreground">12M 5th–95th Band</div>
            <div className="font-semibold">
              {symbol === "SPX"
                ? `${Math.round(endPt.p5).toLocaleString()} – ${Math.round(endPt.p95).toLocaleString()}`
                : `$${endPt.p5.toFixed(0)} – $${endPt.p95.toFixed(0)}`}
            </div>
          </div>
        ) : null}
      </div>

      {mounted && chartData.length > 0 ? (
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height={290} minWidth={0}>
            <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} interval={4} />
              <YAxis
                domain={[minBound, maxBound]}
                allowDataOverflow
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                width={58}
                tickFormatter={(val: number) =>
                  symbol === "SPX" ? Math.round(val).toLocaleString() : `$${Math.round(val)}`
                }
              />
              <Tooltip content={<FanTooltip symbol={symbol} />} />
              <ReferenceLine
                y={currentPrice}
                stroke="rgba(148,163,184,0.55)"
                strokeDasharray="4 4"
              />
              <Area
                type="monotone"
                dataKey="outerRange"
                stroke={accentHex}
                strokeOpacity={0.25}
                strokeWidth={1}
                fill={accentHex}
                fillOpacity={0.14}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="innerRange"
                stroke={accentHex}
                strokeOpacity={0.35}
                strokeWidth={1}
                fill={accentHex}
                fillOpacity={0.28}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="p50"
                stroke={accentHex}
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="bg-muted/40 h-[290px] w-full animate-pulse rounded-lg" />
      )}

      {endPt ? (
        <p className="sr-only">
          {title} for {symbol}: 12-month median is {endPt.p50}, 5th to 95th percentile band spans{" "}
          {endPt.p5} to {endPt.p95}.
        </p>
      ) : null}
    </div>
  );
}
