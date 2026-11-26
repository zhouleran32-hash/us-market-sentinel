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
import { formatCurrency, formatPercent } from "@/lib/format";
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
        {symbol} payoff diagram around spot {formatCurrency(spotPrice, { decimals: 2 })}.
        Breakevens:{" "}
        {breakevens.length > 0
          ? breakevens.map((b) => formatCurrency(b, { decimals: 2 })).join(", ")
          : "none"}
        .
      </div>
      <div className="text-muted-foreground h-72 w-full min-w-0">
        {isMounted ? (
          <ResponsiveContainer width="100%" height={288} minWidth={0}>
            <LineChart data={curve} margin={{ top: 14, right: 18, left: 10, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.22} />
              <XAxis
                dataKey="underlyingPrice"
                tickFormatter={(v) => formatCurrency(Number(v), { decimals: 0 })}
                tick={{ fontSize: 12, fill: "currentColor" }}
                label={{
                  value: `${symbol} price at expiration (USD)`,
                  position: "insideBottom",
                  offset: -12,
                  fill: "currentColor",
                  fontSize: 12,
                }}
              />
              <YAxis
                tickFormatter={(v) => formatCurrency(Number(v), { decimals: 0, signed: true })}
                tick={{ fontSize: 12, fill: "currentColor" }}
                width={74}
                label={{
                  value: "Profit / Loss (USD)",
                  angle: -90,
                  position: "insideLeft",
                  style: { textAnchor: "middle", fill: "currentColor", fontSize: 12 },
                }}
              />
              <Tooltip
                formatter={(value, name) => {
                  const num = Number(value ?? 0);
                  const label =
                    name === "expiryPnlUsd" ? "At expiration" : "Today (Black-Scholes estimate)";
                  return [formatCurrency(num, { decimals: 0, signed: true }), label];
                }}
                labelFormatter={(label, payload) => {
                  const row = payload?.[0]?.payload as PayoffCurvePoint | undefined;
                  const move = row
                    ? ` (${formatPercent(row.movePct, { decimals: 1, signed: true })})`
                    : "";
                  return `${symbol} at ${formatCurrency(Number(label), { decimals: 2 })}${move}`;
                }}
                contentStyle={{
                  backgroundColor: "var(--card)",
                  borderColor: "var(--border)",
                  borderRadius: "8px",
                  fontSize: "13px",
                  color: "var(--foreground)",
                }}
              />
              <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.5} />
              <ReferenceLine
                x={spotPrice}
                stroke="#0284c7"
                strokeDasharray="4 4"
                label={{
                  value: "Spot",
                  position: "top",
                  fill: "#0284c7",
                  fontSize: 11,
                }}
              />
              {breakevens.slice(0, 2).map((be) => (
                <ReferenceLine
                  key={be}
                  x={be}
                  stroke="#b45309"
                  strokeDasharray="2 3"
                  label={{
                    value: `BE ${formatCurrency(be, { decimals: 0 })}`,
                    position: "insideTopRight",
                    fill: "#b45309",
                    fontSize: 11,
                  }}
                />
              ))}
              <Line
                type="monotone"
                dataKey="expiryPnlUsd"
                name="expiryPnlUsd"
                stroke="#047857"
                strokeWidth={2.5}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="tZeroPnlUsd"
                name="tZeroPnlUsd"
                stroke="#4f46e5"
                strokeWidth={1.75}
                strokeDasharray="5 4"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="bg-muted/20 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-sm">
            Rendering payoff curve...
          </div>
        )}
      </div>
    </div>
  );
}
