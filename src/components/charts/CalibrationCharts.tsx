"use client";

import * as React from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent } from "@/lib/format";
import type { ReliabilityBin } from "@/lib/risk/calibration";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

export function ReliabilityCalibrationChart({ bins }: { bins: ReliabilityBin[] }) {
  const isMounted = useIsMounted();
  const [isDark, setIsDark] = React.useState(true);

  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  const tickColor = isDark ? "#cbd5e1" : "#334155";
  const predStroke = isDark ? "#38bdf8" : "#0369a1";
  const realStroke = isDark ? "#fbbf24" : "#b45309";

  const chartData = bins.map((b) => ({
    label: `${b.binLabel} (${b.count})`,
    predictedPct: b.meanPredictedPct,
    realizedPct: b.realizedRatePct,
    idealPct: b.meanPredictedPct,
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LineChartIcon className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>Reliability (Calibration) Curve — 15% or Larger Drop Within 6 Months</span>
        </CardTitle>
        <CardDescription>
          Compares predicted probability against actual realized drawdown frequency across Core risk
          bins. Closer to the dashed diagonal means better calibration.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="h-[290px] w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={290} minWidth={0}>
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 6, bottom: 18 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: tickColor }}
                  label={{
                    value: "Core risk score bin (weekly observations)",
                    position: "insideBottom",
                    offset: -10,
                    style: { fontSize: 12, fill: tickColor },
                  }}
                />
                <YAxis
                  domain={[0, "auto"]}
                  tick={{ fontSize: 12, fill: tickColor }}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                  label={{
                    value: "Rate (%)",
                    angle: -90,
                    position: "insideLeft",
                    style: { fontSize: 12, fill: tickColor, textAnchor: "middle" },
                  }}
                />
                <Tooltip
                  formatter={(val, name) => [
                    formatPercent(Number(val ?? 0), { decimals: 1 }),
                    String(name),
                  ]}
                  contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
                />
                <Legend
                  wrapperStyle={{ fontSize: "13px", paddingTop: "8px" }}
                  formatter={(val) => <span className="text-foreground">{String(val)}</span>}
                />
                <Line
                  type="monotone"
                  dataKey="idealPct"
                  name="Ideal Calibration (Predicted = Realized)"
                  stroke="#64748b"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedPct"
                  name="Model Predicted (%)"
                  stroke={predStroke}
                  strokeWidth={2.25}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="realizedPct"
                  name="Realized Drawdown Rate (%)"
                  stroke={realStroke}
                  strokeWidth={2.5}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-[14px]">
              Loading reliability curve...
            </div>
          )}
        </div>
        <p className="sr-only">
          Reliability calibration curve comparing model predicted vs realized 15% drawdown
          frequency:{" "}
          {bins
            .map(
              (b) =>
                `Core bin ${b.binLabel} (${b.count} observations): predicted ${b.meanPredictedPct}%, realized ${b.realizedRatePct}%`
            )
            .join("; ")}
        </p>
      </CardContent>
    </Card>
  );
}
