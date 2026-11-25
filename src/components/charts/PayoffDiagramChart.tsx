"use client";

import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PayoffCurvePoint } from "@/lib/options/payoff";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

interface PayoffDiagramChartProps {
  symbol: string;
  spotPrice: number;
  breakevens: number[];
  curve: PayoffCurvePoint[];
}

export function PayoffDiagramChart({
  symbol,
  spotPrice,
  breakevens,
  curve,
}: PayoffDiagramChartProps) {
  const isMounted = useIsMounted();

  return (
    <div className="w-full min-w-0">
      <div className="sr-only">
        {symbol} payoff diagram around spot ${spotPrice.toFixed(2)}. Breakevens:{" "}
        {breakevens.length > 0 ? breakevens.map((b) => `$${b.toFixed(2)}`).join(", ") : "none"}.
      </div>
      <div className="h-64 w-full min-w-0">
        {isMounted ? (
          <ResponsiveContainer width="100%" height={256} minWidth={0}>
            <LineChart data={curve} margin={{ top: 10, right: 16, left: 6, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis
                dataKey="underlyingPrice"
                tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
                tick={{ fontSize: 11 }}
              />
              <YAxis
                tickFormatter={(v) =>
                  `${Number(v) < 0 ? "-" : ""}$${Math.abs(Number(v)).toLocaleString("en-US")}`
                }
                tick={{ fontSize: 11 }}
                width={68}
              />
              <Tooltip
                formatter={(value, name) => {
                  const num = Number(value ?? 0);
                  const label = name === "expiryPnlUsd" ? "At Expiry" : "Today (T+0 BS Model)";
                  return [
                    `${num >= 0 ? "+" : "-"}$${Math.abs(num).toLocaleString("en-US")}`,
                    label,
                  ];
                }}
                labelFormatter={(label, payload) => {
                  const row = payload?.[0]?.payload as PayoffCurvePoint | undefined;
                  const move = row ? ` (${row.movePct >= 0 ? "+" : ""}${row.movePct}%)` : "";
                  return `${symbol} @ $${Number(label).toFixed(2)}${move}`;
                }}
                contentStyle={{
                  backgroundColor: "rgba(15, 23, 42, 0.95)",
                  borderColor: "rgba(148, 163, 184, 0.3)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "#f8fafc",
                }}
              />
              <ReferenceLine y={0} stroke="#94a3b8" strokeWidth={1.5} />
              <ReferenceLine
                x={spotPrice}
                stroke="#38bdf8"
                strokeDasharray="4 4"
                label={{
                  value: "Spot",
                  position: "top",
                  fill: "#38bdf8",
                  fontSize: 10,
                }}
              />
              {breakevens.slice(0, 2).map((be) => (
                <ReferenceLine
                  key={be}
                  x={be}
                  stroke="#f59e0b"
                  strokeDasharray="2 3"
                  label={{
                    value: `BE $${be.toFixed(0)}`,
                    position: "insideTopRight",
                    fill: "#f59e0b",
                    fontSize: 10,
                  }}
                />
              ))}
              <Line
                type="monotone"
                dataKey="expiryPnlUsd"
                name="expiryPnlUsd"
                stroke="#10b981"
                strokeWidth={2.5}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="tZeroPnlUsd"
                name="tZeroPnlUsd"
                stroke="#818cf8"
                strokeWidth={1.75}
                strokeDasharray="5 4"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="bg-muted/20 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-xs">
            Rendering payoff curve...
          </div>
        )}
      </div>
    </div>
  );
}
