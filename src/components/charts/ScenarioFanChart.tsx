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
import { formatCurrency, formatNumber } from "@/lib/format";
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
    symbol === "SPX"
      ? `${formatNumber(n, { decimals: 0 })} points`
      : formatCurrency(n, { decimals: 1 });

  return (
    <div className="bg-card/95 rounded-lg border p-3 text-sm shadow-lg backdrop-blur">
      <div className="text-foreground mb-1.5 font-semibold">
        +{pt.stepTd} trading days ({pt.label})
      </div>
      <div className="space-y-1 tabular-nums">
        <div className="text-emerald-700 dark:text-emerald-300">95th percentile: {fmt(pt.p95)}</div>
        <div className="text-sky-700 dark:text-sky-300">75th percentile: {fmt(pt.p75)}</div>
        <div className="text-foreground font-semibold">Median (50th): {fmt(pt.p50)}</div>
        <div className="text-amber-800 dark:text-amber-300">25th percentile: {fmt(pt.p25)}</div>
        <div className="text-red-700 dark:text-red-300">5th percentile (Tail): {fmt(pt.p5)}</div>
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
  accentHex = "#0284c7",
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
    <div data-testid={testId} className="bg-card min-w-0 rounded-xl border p-5 sm:p-6">
      <div className="mb-4 space-y-2">
        <h3 className="text-lg leading-snug font-semibold text-balance">{title}</h3>
        <p className="text-muted-foreground prose-measure text-sm leading-relaxed text-pretty">
          {subtitle}
        </p>
        {endPt ? (
          <div className="bg-muted/35 text-foreground flex flex-wrap items-baseline justify-between gap-2 rounded-lg border px-3 py-2 text-sm tabular-nums">
            <span className="text-muted-foreground">12-month 5th to 95th percentile range</span>
            <span className="font-semibold">
              {symbol === "SPX"
                ? `${formatNumber(endPt.p5, { decimals: 0 })} to ${formatNumber(endPt.p95, { decimals: 0 })} points`
                : `${formatCurrency(endPt.p5, { decimals: 0 })} to ${formatCurrency(endPt.p95, { decimals: 0 })}`}
            </span>
          </div>
        ) : null}
      </div>

      {mounted && chartData.length > 0 ? (
        <div className="text-muted-foreground h-[300px] w-full">
          <ResponsiveContainer width="100%" height={300} minWidth={0}>
            <ComposedChart data={chartData} margin={{ top: 10, right: 16, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: "currentColor" }}
                interval={4}
                label={{
                  value: "Forward trading horizon",
                  position: "insideBottom",
                  offset: -12,
                  fill: "currentColor",
                  fontSize: 12,
                }}
              />
              <YAxis
                domain={[minBound, maxBound]}
                allowDataOverflow
                tick={{ fontSize: 12, fill: "currentColor" }}
                width={68}
                tickFormatter={(val: number) =>
                  symbol === "SPX"
                    ? formatNumber(val, { decimals: 0 })
                    : formatCurrency(val, { decimals: 0 })
                }
                label={{
                  value: symbol === "SPX" ? "Index level (points)" : "Price (USD)",
                  angle: -90,
                  position: "insideLeft",
                  style: { textAnchor: "middle", fill: "currentColor", fontSize: 12 },
                }}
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
                strokeOpacity={0.3}
                strokeWidth={1}
                fill={accentHex}
                fillOpacity={0.14}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="innerRange"
                stroke={accentHex}
                strokeOpacity={0.4}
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
        <div className="bg-muted/40 h-[300px] w-full animate-pulse rounded-lg" />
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
