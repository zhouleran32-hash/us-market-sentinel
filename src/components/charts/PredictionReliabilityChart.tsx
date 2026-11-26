"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatPercent } from "@/lib/format";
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
    midpointLabel: `${b.midpointPct.toFixed(0)}%`,
    observedLabel: b.observedRatePct !== null ? `${b.observedRatePct.toFixed(0)}%` : "",
  }));

  return (
    <div className="w-full min-w-0">
      <div className="sr-only">
        Prediction reliability calibration bins comparing forecast probabilities to realized
        drawdown hit rates:{" "}
        {bins
          .map(
            (b) =>
              `${b.binLabel}: ${b.observedRatePct !== null ? `${b.observedRatePct}%` : "no data"} (${b.count} observations)`
          )
          .join("; ")}
      </div>
      <div className="text-muted-foreground h-64 w-full min-w-0">
        {isMounted ? (
          <ResponsiveContainer width="100%" height={256} minWidth={0}>
            <BarChart data={chartData} margin={{ top: 20, right: 16, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.22} />
              <XAxis
                dataKey="binLabel"
                tick={{ fontSize: 12, fill: "currentColor" }}
                label={{
                  value: "Predicted probability range",
                  position: "insideBottom",
                  offset: -12,
                  fill: "currentColor",
                  fontSize: 12,
                }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v) => formatPercent(Number(v), { decimals: 0 })}
                tick={{ fontSize: 12, fill: "currentColor" }}
                width={52}
                label={{
                  value: "Rate (%)",
                  angle: -90,
                  position: "insideLeft",
                  style: { textAnchor: "middle", fill: "currentColor", fontSize: 12 },
                }}
              />
              <Tooltip
                formatter={(v, name) => [
                  formatPercent(Number(v), { decimals: 1 }),
                  name === "observedPct" ? "Observed hit rate" : "Ideal calibration target",
                ]}
                contentStyle={{
                  backgroundColor: "var(--card)",
                  borderColor: "var(--border)",
                  borderRadius: "8px",
                  fontSize: "13px",
                  color: "var(--foreground)",
                }}
              />
              <Legend
                verticalAlign="top"
                height={28}
                formatter={(value) => (
                  <span className="text-foreground text-xs">
                    {value === "observedPct" ? "Observed frequency" : "Ideal calibration"}
                  </span>
                )}
              />
              <Bar dataKey="midpointPct" name="midpointPct" fill="#64748b" radius={[4, 4, 0, 0]}>
                <LabelList
                  dataKey="midpointLabel"
                  position="top"
                  style={{ fontSize: 11, fill: "currentColor" }}
                />
              </Bar>
              <Bar dataKey="observedPct" name="observedPct" fill="#0284c7" radius={[4, 4, 0, 0]}>
                <LabelList
                  dataKey="observedLabel"
                  position="top"
                  style={{ fontSize: 11, fill: "currentColor" }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="bg-muted/20 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-sm">
            Loading reliability calibration chart...
          </div>
        )}
      </div>
    </div>
  );
}
