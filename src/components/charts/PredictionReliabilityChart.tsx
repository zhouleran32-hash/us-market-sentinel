"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReliabilityBinRow } from "@/lib/predictions/engine";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

export function PredictionReliabilityChart({ bins }: { bins: ReliabilityBinRow[] }) {
  const isMounted = useIsMounted();
  const chartData = bins.map((b) => ({
    ...b,
    observedPct: b.observedRatePct ?? 0,
  }));

  return (
    <div className="w-full min-w-0">
      <div className="sr-only">
        Prediction reliability calibration bins comparing forecast probabilities to realized
        drawdown hit rates:{" "}
        {bins
          .map(
            (b) =>
              `${b.binLabel}: ${b.observedRatePct !== null ? `${b.observedRatePct}%` : "no data"} (${b.count} obs)`
          )
          .join("; ")}
      </div>
      <div className="h-60 w-full min-w-0">
        {isMounted ? (
          <ResponsiveContainer width="100%" height={240} minWidth={0}>
            <BarChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="binLabel" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(v, name) => [
                  `${Number(v).toFixed(1)}%`,
                  name === "observedPct" ? "Observed Hit Rate" : "Perfect Calibration Reference",
                ]}
                contentStyle={{
                  backgroundColor: "rgba(15, 23, 42, 0.95)",
                  borderColor: "rgba(148, 163, 184, 0.3)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "#f8fafc",
                }}
              />
              <Bar dataKey="midpointPct" name="midpointPct" fill="#475569" radius={[4, 4, 0, 0]} />
              <Bar dataKey="observedPct" name="observedPct" fill="#38bdf8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="bg-muted/20 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-xs">
            Loading reliability calibration chart...
          </div>
        )}
      </div>
    </div>
  );
}
