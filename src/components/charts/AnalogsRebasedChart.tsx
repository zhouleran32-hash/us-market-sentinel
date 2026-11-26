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
import { formatNumber, formatPercent } from "@/lib/format";
import type { AnalogMatchSummary } from "@/lib/risk/analogs";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

const LIGHT_LINES = ["#0369a1", "#92400e", "#047857", "#be185d", "#6d28d9"];
const DARK_LINES = ["#38bdf8", "#fbbf24", "#34d399", "#f472b6", "#c084fc"];

export function AnalogsRebasedChart({ topAnalogs }: { topAnalogs: AnalogMatchSummary[] }) {
  const isMounted = useIsMounted();
  const [isDark, setIsDark] = React.useState(true);

  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  const lineColors = isDark ? DARK_LINES : LIGHT_LINES;
  const tickColor = isDark ? "#cbd5e1" : "#334155";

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
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GitCommitHorizontal
            className="h-5 w-5 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          <span>Top 5 Historical Analogs — Forward S&amp;P 500 Paths (Start = 100)</span>
        </CardTitle>
        <CardDescription>
          Real 12-month paths (0 to 252 trading days ahead) after the closest non-overlapping dates
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="h-[290px] w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={290} minWidth={0}>
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis
                  dataKey="stepTd"
                  tick={{ fontSize: 12, fill: tickColor }}
                  tickFormatter={(v) => `${v}d`}
                  label={{
                    value: "Trading days ahead",
                    position: "insideBottom",
                    offset: -12,
                    style: { fontSize: 12, fill: tickColor },
                  }}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fontSize: 12, fill: tickColor }}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}`}
                  label={{
                    value: "Index (Start = 100)",
                    angle: -90,
                    position: "insideLeft",
                    style: { fontSize: 12, fill: tickColor, textAnchor: "middle" },
                  }}
                />
                <ReferenceLine y={100} stroke="#64748b" strokeDasharray="4 4" />
                <Tooltip
                  formatter={(val, name) => [
                    formatNumber(Number(val ?? 100), { decimals: 1 }),
                    String(name),
                  ]}
                  labelFormatter={(lbl) => `+${String(lbl)} trading days ahead`}
                  contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
                />
                <Legend
                  wrapperStyle={{ fontSize: "13px", paddingTop: "8px" }}
                  formatter={(val) => <span className="text-foreground">{String(val)}</span>}
                />
                {topAnalogs.slice(0, 5).map((analog, idx) => (
                  <Line
                    key={analog.date}
                    type="monotone"
                    dataKey={analog.date}
                    name={`${analog.date} (${formatPercent(analog.similarityPct, { decimals: 1 })})`}
                    stroke={lineColors[idx % lineColors.length]}
                    strokeWidth={idx === 0 ? 2.5 : 1.75}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-[14px]">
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
