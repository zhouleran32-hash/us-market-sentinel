"use client";

import * as React from "react";
import { GitCommitHorizontal } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AnalogMatchSummary } from "@/lib/risk/analogs";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

const LINE_COLORS = ["#0ea5e9", "#f59e0b", "#10b981", "#ec4899", "#a855f7"];

export function AnalogsRebasedChart({ topAnalogs }: { topAnalogs: AnalogMatchSummary[] }) {
  const isMounted = useIsMounted();

  const stepMap = new Map<number, Record<string, number>>();
  for (const analog of topAnalogs.slice(0, 5)) {
    const key = analog.date;
    for (const pt of analog.rebasedPath) {
      const existing = stepMap.get(pt.stepTd) ?? { stepTd: pt.stepTd };
      existing[key] = pt.value;
      stepMap.set(pt.stepTd, existing);
    }
  }

  const chartData = Array.from(stepMap.values()).sort((a, b) => (a.stepTd ?? 0) - (b.stepTd ?? 0));

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <GitCommitHorizontal className="h-4 w-4 text-sky-500" aria-hidden="true" />
          <span>Top 5 Historical Analogs — Forward S&amp;P 500 Paths (Rebased = 100)</span>
        </CardTitle>
        <CardDescription>
          Real subsequent 12-month trading trajectories (0 to +252 trading days) after the closest
          non-overlapping historical dates
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="h-64 w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={256} minWidth={0}>
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="stepTd" tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}d`} />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}`}
                />
                <ReferenceLine y={100} stroke="#64748b" strokeDasharray="4 4" />
                <Tooltip
                  formatter={(val, name) => [
                    `${Number(val ?? 100).toFixed(1)}`,
                    `Analog ${String(name)}`,
                  ]}
                  labelFormatter={(lbl) => `+${String(lbl)} trading days ahead`}
                  contentStyle={{ fontSize: "11px", borderRadius: "8px" }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {topAnalogs.slice(0, 5).map((analog, idx) => (
                  <Line
                    key={analog.date}
                    type="monotone"
                    dataKey={analog.date}
                    name={`${analog.date} (${analog.similarityPct}%)`}
                    stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                    strokeWidth={idx === 0 ? 2.5 : 1.75}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-xs">
              Loading analog paths...
            </div>
          )}
        </div>

        <p className="sr-only">
          Top 5 historical analog S&amp;P 500 forward paths rebased to 100:{" "}
          {topAnalogs
            .slice(0, 5)
            .map(
              (a) =>
                `${a.date} (${a.similarityPct}% similarity, 12m return ${a.forwardReturns["12M"] ?? "N/A"}%)`
            )
            .join("; ")}
        </p>
      </CardContent>
    </Card>
  );
}
