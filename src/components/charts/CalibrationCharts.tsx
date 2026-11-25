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

  const chartData = bins.map((b) => ({
    label: `${b.binLabel} (n=${b.count})`,
    predictedPct: b.meanPredictedPct,
    realizedPct: b.realizedRatePct,
    idealPct: b.meanPredictedPct,
  }));

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <LineChartIcon className="h-4 w-4 text-sky-500" aria-hidden="true" />
          <span>Reliability (Calibration) Curve — ≥15% Drop Within 6 Months</span>
        </CardTitle>
        <CardDescription>
          Compares logistic Core model predicted probability vs actual realized 6-month drawdown
          rate across Core risk bins (closer to ideal diagonal = better calibrated)
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div className="h-64 w-full min-w-0">
          {isMounted && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={256} minWidth={0}>
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 6 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis
                  domain={[0, "auto"]}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                />
                <Tooltip
                  formatter={(val, name) => [`${Number(val ?? 0).toFixed(1)}%`, String(name)]}
                  contentStyle={{ fontSize: "12px", borderRadius: "8px" }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Line
                  type="monotone"
                  dataKey="idealPct"
                  name="Ideal Calibration (Pred = Realized)"
                  stroke="#94a3b8"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="predictedPct"
                  name="Model Predicted P (%)"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="realizedPct"
                  name="Realized Drawdown Rate (%)"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded-lg border text-xs">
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
                `Core bin ${b.binLabel} (n=${b.count}): predicted ${b.meanPredictedPct}%, realized ${b.realizedRatePct}%`
            )
            .join("; ")}
        </p>
      </CardContent>
    </Card>
  );
}
