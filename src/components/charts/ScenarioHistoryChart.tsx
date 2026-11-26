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
import { formatPercent } from "@/lib/format";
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
  const [isDark, setIsDark] = React.useState(true);

  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  const tickColor = isDark ? "#cbd5e1" : "#334155";

  return (
    <div data-testid="scenario-history-chart" className="bg-card rounded-xl border p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-[18px] leading-[1.25] font-semibold">
            Scenario History (Near-Term Probability Shifts Over Time)
          </h3>
          <p className="text-muted-foreground max-w-[70ch] text-[15px] leading-[1.5]">
            Daily saved snapshots showing how 1 to 3 month scenario odds shift over time.
          </p>
        </div>
        <span className="text-muted-foreground text-[13px] tabular-nums">
          {history.length} saved snapshot{history.length === 1 ? "" : "s"}
        </span>
      </div>

      {mounted && history.length > 0 ? (
        <div className="h-[290px] w-full min-w-0">
          <ResponsiveContainer width="100%" height={290} minWidth={0}>
            <AreaChart data={history} margin={{ top: 8, right: 12, left: 6, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis dataKey="asOfDate" tick={{ fontSize: 12, fill: tickColor }} minTickGap={24} />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 12, fill: tickColor }}
                width={52}
                tickFormatter={(v: number) => `${Math.round(v)}%`}
                label={{
                  value: "Share (%)",
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 12, fill: tickColor, textAnchor: "middle" },
                }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? "rgba(13, 19, 33, 0.96)" : "rgba(255, 255, 255, 0.98)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "8px",
                  fontSize: "13px",
                  color: "var(--fg-primary)",
                }}
                formatter={(val, name) => [
                  formatPercent(Number(val ?? 0), { decimals: 1 }),
                  String(name ?? ""),
                ]}
              />
              <Legend
                wrapperStyle={{ fontSize: "13px", paddingTop: "8px" }}
                formatter={(val) => <span className="text-foreground">{String(val)}</span>}
              />
              <Area
                type="monotone"
                dataKey="nearGrindHigher"
                name="A. Grind higher"
                stackId="1"
                stroke="#047857"
                fill="#10b981"
                fillOpacity={0.72}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearChoppyRange"
                name="B. Choppy range"
                stackId="1"
                stroke="#0369a1"
                fill="#0ea5e9"
                fillOpacity={0.72}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearHealthyCorrection"
                name="C. Correction (10–20%)"
                stackId="1"
                stroke="#b45309"
                fill="#f59e0b"
                fillOpacity={0.75}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearBearLeg"
                name="D. Bear leg (20–30%)"
                stackId="1"
                stroke="#c2410c"
                fill="#f97316"
                fillOpacity={0.8}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="nearCrash"
                name="E. Crash (≥30%)"
                stackId="1"
                stroke="#be123c"
                fill="#e11d48"
                fillOpacity={0.85}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="bg-muted/35 text-muted-foreground flex h-[260px] items-center justify-center rounded-lg border text-[14px]">
          Scenario snapshot history populates automatically after each sync or backfill.
        </div>
      )}
    </div>
  );
}
