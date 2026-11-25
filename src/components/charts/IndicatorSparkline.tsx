"use client";

import * as React from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";

interface IndicatorSparklineProps {
  data: Array<{ date: string; value: number }>;
  unit: string;
  label: string;
}

const emptySubscribe = () => () => {};

export function IndicatorSparkline({ data, unit, label }: IndicatorSparklineProps) {
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (data.length < 2) {
    return (
      <div
        className="bg-muted/40 text-muted-foreground flex h-14 items-center justify-center rounded-md border px-2 text-center text-[11px]"
        aria-label={`${label} mini chart: ${data.length === 1 ? "single live point recorded" : "no history"}`}
      >
        {data.length === 1 ? "1 live snapshot today (trend builds daily)" : "No chart points yet"}
      </div>
    );
  }

  const first = data[0]!.value;
  const last = data[data.length - 1]!.value;
  const isUp = last >= first;
  const strokeColor = isUp ? "#10b981" : "#f59e0b";

  return (
    <div
      className="h-14 w-full min-w-0"
      role="img"
      aria-label={`${label} trend from ${first} ${unit} on ${data[0]!.date} to ${last} ${unit} on ${data[data.length - 1]!.date}`}
    >
      {mounted ? (
        <ResponsiveContainer width="100%" height={56} minWidth={0}>
          <LineChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
            <YAxis domain={["dataMin", "dataMax"]} hide />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as { date: string; value: number } | undefined;
                if (!row) return null;
                return (
                  <div className="bg-card text-foreground rounded border px-2 py-1 font-mono text-[11px] shadow-sm">
                    {row.date}: {row.value} {unit}
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke={strokeColor}
              strokeWidth={1.75}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="bg-muted/30 h-14 w-full animate-pulse rounded" />
      )}
    </div>
  );
}
