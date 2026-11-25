"use client";

import * as React from "react";
import { ArrowDownRight, ArrowUpRight, BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

export function WhatChangedWaterfall({ risk }: { risk: RiskDashboardPayload }) {
  const [horizon, setHorizon] = React.useState<"1d" | "1w">("1d");
  const isMounted = useIsMounted();

  const waterfall = horizon === "1d" ? risk.waterfall1d : risk.waterfall1w;
  const movers = horizon === "1d" ? risk.topMovers1d : risk.topMovers1w;
  const totalDelta = horizon === "1d" ? risk.deltas.change1d : risk.deltas.change1w;
  const refDate = horizon === "1d" ? risk.deltas.prev1dDate : risk.deltas.prev1wDate;

  const nonZeroBars = waterfall.filter((d) => Math.abs(d.deltaPts) >= 0.0005);
  const chartData = (nonZeroBars.length > 0 ? nonZeroBars : waterfall.slice(0, 6)).map((item) => ({
    name: item.label
      .replace(" and Market Structure", "")
      .replace(" and Financing", "")
      .replace(" and Geopolitics", "")
      .replace(" and Momentum", "")
      .replace(" and Policy", "")
      .replace(" and Labor", ""),
    fullName: item.label,
    deltaPts: item.deltaPts,
  }));

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <span>What Changed Waterfall</span>
            </CardTitle>
            <CardDescription className="mt-0.5">
              {refDate
                ? `Composite shift vs ${refDate}: ${
                    totalDelta === null
                      ? "—"
                      : `${totalDelta >= 0 ? "+" : ""}${totalDelta.toFixed(2)} pts`
                  }`
                : "Needs at least 2 daily snapshots for delta attribution"}
            </CardDescription>
          </div>

          <div
            className="bg-muted inline-flex rounded-lg border p-0.5 text-xs"
            role="tablist"
            aria-label="Waterfall comparison horizon"
          >
            <button
              type="button"
              role="tab"
              aria-selected={horizon === "1d"}
              onClick={() => setHorizon("1d")}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors ${
                horizon === "1d"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Since Yesterday
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={horizon === "1w"}
              onClick={() => setHorizon("1w")}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition-colors ${
                horizon === "1w"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Since Last Week
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="h-52 w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={208} minWidth={0}>
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
              >
                <XAxis
                  type="number"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(2)}`}
                />
                <YAxis type="category" dataKey="name" width={126} tick={{ fontSize: 11 }} />
                <ReferenceLine x={0} stroke="#64748b" strokeDasharray="3 3" />
                <Tooltip
                  formatter={(val) => [
                    `${Number(val ?? 0) >= 0 ? "+" : ""}${Number(val ?? 0).toFixed(3)} pts`,
                    "Delta",
                  ]}
                  labelFormatter={(_, payload) => String(payload?.[0]?.payload?.fullName ?? "")}
                  contentStyle={{ fontSize: "12px", borderRadius: "8px" }}
                />
                <Bar dataKey="deltaPts" isAnimationActive={false} radius={[3, 3, 3, 3]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.fullName}
                      fill={
                        entry.deltaPts > 0 ? "#ef4444" : entry.deltaPts < 0 ? "#10b981" : "#94a3b8"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-xs">
              Loading waterfall attribution...
            </div>
          )}
        </div>

        <p className="sr-only">
          Composite score delta waterfall vs {refDate ?? "previous baseline"}.{" "}
          {waterfall
            .slice(0, 5)
            .map((w) => `${w.label}: ${w.deltaPts >= 0 ? "+" : ""}${w.deltaPts.toFixed(3)} points`)
            .join("; ")}
        </p>

        {/* Top Indicator Contribution Movers */}
        <div className="space-y-1.5 border-t pt-3">
          <div className="text-muted-foreground text-xs font-medium">
            Top Individual Indicator Drivers ({horizon === "1d" ? "1D" : "1W"} Contribution Shift)
          </div>
          {movers.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              Minimal indicator change (&lt; 0.001 pts) over this window.
            </p>
          ) : (
            <div className="divide-y rounded-lg border text-xs">
              {movers.slice(0, 5).map((m) => {
                const up = m.deltaPts > 0;
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{m.label}</span>
                      <span className="text-muted-foreground ml-2 font-mono text-[11px] tabular-nums">
                        {m.previousValue !== null ? m.previousValue.toFixed(2) : "—"} →{" "}
                        {m.currentValue !== null ? m.currentValue.toFixed(2) : "—"} {m.unit}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums ${
                        up
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {up ? (
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {m.deltaPts >= 0 ? "+" : ""}
                      {m.deltaPts.toFixed(3)} pts
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
