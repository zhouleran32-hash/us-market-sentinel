"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ScenarioHistoryPoint } from "@/lib/scenarios/types";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

export function ScenarioHistoryChart({ history }: { history: ScenarioHistoryPoint[] }) {
  const mounted = useIsMounted();

  return (
    <div data-testid="scenario-history-chart" className="bg-card rounded-xl border p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">
            Scenario History (Near-Term Probability Shifts Over Time)
          </h3>
          <p className="text-muted-foreground text-xs">
            Persisted daily SQLite scenario snapshots showing how 1–3 month probabilities evolve
            with regime &amp; composite risk transitions.
          </p>
        </div>
        <span className="text-muted-foreground font-mono text-xs tabular-nums">
          {history.length} saved snapshot{history.length === 1 ? "" : "s"}
        </span>
      </div>

      {mounted && history.length > 0 ? (
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height={260} minWidth={0}>
            <AreaChart data={history} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
              <XAxis dataKey="asOfDate" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={24} />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                width={42}
                tickFormatter={(v: number) => `${Math.round(v)}%`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(15, 23, 42, 0.94)",
                  border: "1px solid rgba(148, 163, 184, 0.25)",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
                formatter={(val, name) => [`${Number(val ?? 0).toFixed(1)}%`, String(name ?? "")]}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Area
                type="monotone"
                dataKey="nearGrindHigher"
                name="A. Grind higher"
                stackId="1"
                stroke="#10b981"
                fill="#10b981"
                fillOpacity={0.7}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearChoppyRange"
                name="B. Choppy range"
                stackId="1"
                stroke="#0ea5e9"
                fill="#0ea5e9"
                fillOpacity={0.7}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearHealthyCorrection"
                name="C. Correction (10–20%)"
                stackId="1"
                stroke="#f59e0b"
                fill="#f59e0b"
                fillOpacity={0.75}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearBearLeg"
                name="D. Bear leg (20–30%)"
                stackId="1"
                stroke="#f97316"
                fill="#f97316"
                fillOpacity={0.8}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearCrash"
                name="E. Crash (>=30%)"
                stackId="1"
                stroke="#e11d48"
                fill="#e11d48"
                fillOpacity={0.85}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="bg-muted/35 text-muted-foreground flex h-[260px] items-center justify-center rounded-lg border text-xs">
          Scenario snapshot history populates automatically after each sync or backfill.
        </div>
      )}
    </div>
  );
}
