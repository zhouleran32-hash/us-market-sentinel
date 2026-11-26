"use client";

import * as React from "react";
import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RiskStatusPill } from "@/components/risk/RiskStatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAsOf, formatIndicatorValue, formatNumber, formatScorePoints } from "@/lib/format";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

function useIsDarkMode() {
  const [isDark, setIsDark] = React.useState(true);
  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

export function WhatChangedWaterfall({ risk }: { risk: RiskDashboardPayload }) {
  const [horizon, setHorizon] = React.useState<"1d" | "1w">("1d");
  const isMounted = useIsMounted();
  const isDark = useIsDarkMode();

  const waterfall = horizon === "1d" ? risk.waterfall1d : risk.waterfall1w;
  const movers = horizon === "1d" ? risk.topMovers1d : risk.topMovers1w;
  const totalDelta = horizon === "1d" ? risk.deltas.change1d : risk.deltas.change1w;
  const refDate = horizon === "1d" ? risk.deltas.prev1dDate : risk.deltas.prev1wDate;

  // SPEC 2.16 #5: Always show ALL 9 pillars (+ any adjustments if non-zero), full category labels, sorted by magnitude.
  const wfById = new Map(waterfall.map((w) => [w.categoryId, w]));
  const allPillarRows = risk.current.categories.map((cat) => {
    const existing = wfById.get(cat.id);
    return {
      fullName: cat.label,
      deltaPts: existing ? existing.deltaPts : 0,
    };
  });

  const adjRow = wfById.get("adjustments");
  if (adjRow && Math.abs(adjRow.deltaPts) >= 0.001) {
    allPillarRows.push({ fullName: "Confluence / Relief", deltaPts: adjRow.deltaPts });
  }

  const chartData = allPillarRows
    .sort((a, b) => Math.abs(b.deltaPts) - Math.abs(a.deltaPts) || b.deltaPts - a.deltaPts)
    .map((item) => ({
      name: item.fullName,
      deltaPts: item.deltaPts,
      formattedLabel: formatNumber(item.deltaPts, { decimals: 2, signed: true }),
    }));

  const axisTitle =
    horizon === "1d" ? "Change in points since yesterday" : "Change in points since last week";
  const axisTickColor = isDark ? "#cbd5e1" : "#334155";
  const valueLabelColor = isDark ? "#f8fafc" : "#0f172a";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <BarChart3
                className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300"
                aria-hidden="true"
              />
              <span>What Changed Waterfall</span>
            </CardTitle>
            <CardDescription>
              {refDate ? (
                <span className="tabular-nums">
                  Total shift vs {formatAsOf(refDate)}:{" "}
                  {totalDelta === null ? "N/A" : formatScorePoints(totalDelta, { signed: true })}
                </span>
              ) : (
                "Needs at least 2 daily snapshots for change attribution."
              )}
            </CardDescription>
          </div>

          <div
            className="bg-muted inline-flex shrink-0 rounded-lg border p-0.5 text-[13px]"
            role="tablist"
            aria-label="Waterfall comparison horizon"
          >
            <button
              type="button"
              role="tab"
              aria-selected={horizon === "1d"}
              onClick={() => setHorizon("1d")}
              className={`cursor-pointer rounded-md px-3 py-1.5 font-medium transition-colors ${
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
              className={`cursor-pointer rounded-md px-3 py-1.5 font-medium transition-colors ${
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

      <CardContent className="space-y-5">
        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 text-[13px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-red-700 dark:text-red-300">
            <span
              className="h-2.5 w-2.5 rounded-xs bg-red-600 dark:bg-red-400"
              aria-hidden="true"
            />
            <span>↑ Higher risk</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
            <span
              className="h-2.5 w-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-400"
              aria-hidden="true"
            />
            <span>↓ Lower risk</span>
          </span>
        </div>

        <div className="h-[300px] w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300} minWidth={0}>
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 6, right: 48, left: 6, bottom: 26 }}
              >
                <XAxis
                  type="number"
                  tick={{ fontSize: 12, fill: axisTickColor }}
                  tickFormatter={(v) => formatNumber(Number(v), { decimals: 2, signed: true })}
                  label={{
                    value: axisTitle,
                    position: "insideBottom",
                    offset: -16,
                    style: { fontSize: 12, fill: axisTickColor, fontWeight: 500 },
                  }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={185}
                  tick={{ fontSize: 12, fill: axisTickColor }}
                />
                <ReferenceLine x={0} stroke="#64748b" strokeDasharray="3 3" />
                <Tooltip
                  formatter={(val) => [
                    formatScorePoints(Number(val ?? 0), { decimals: 3, signed: true }),
                    "Change",
                  ]}
                  contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
                />
                <Bar dataKey="deltaPts" isAnimationActive={false} radius={[4, 4, 4, 4]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={
                        entry.deltaPts > 0.0005
                          ? "#dc2626"
                          : entry.deltaPts < -0.0005
                            ? "#059669"
                            : "#94a3b8"
                      }
                    />
                  ))}
                  <LabelList
                    dataKey="formattedLabel"
                    position="right"
                    style={{ fontSize: 12, fontWeight: 600, fill: valueLabelColor }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-[14px]">
              Loading waterfall attribution...
            </div>
          )}
        </div>

        <p className="sr-only">
          Composite score delta waterfall across all nine risk pillars versus{" "}
          {refDate ? formatAsOf(refDate) : "previous baseline"}.{" "}
          {chartData
            .map(
              (w) => `${w.name}: ${formatScorePoints(w.deltaPts, { decimals: 3, signed: true })}`
            )
            .join("; ")}
        </p>

        {/* SPEC 2.16 #6: Top Indicator Drivers — two lines per item + point-change chip on right */}
        <div className="space-y-3 border-t pt-4">
          <div className="text-foreground text-[15px] font-semibold">
            Top Individual Indicator Drivers ({horizon === "1d" ? "1-day" : "1-week"} shift)
          </div>
          {movers.length === 0 ? (
            <p className="text-muted-foreground text-[14px]">
              No indicator shifted by at least 0.001 points over this period.
            </p>
          ) : (
            <div className="divide-y rounded-xl border">
              {movers.slice(0, 5).map((m) => (
                <div
                  key={m.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="truncate text-[15px] font-medium" title={m.label}>
                      {m.label}
                    </div>
                    <div className="text-muted-foreground text-[14px] tabular-nums">
                      {formatIndicatorValue(m.previousValue, m.unit)} to{" "}
                      {formatIndicatorValue(m.currentValue, m.unit)}
                    </div>
                  </div>
                  <RiskStatusPill
                    riskDelta={m.deltaPts}
                    valueText={formatScorePoints(m.deltaPts, { signed: true })}
                    showDirectionWords={false}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
