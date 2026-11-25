"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Calculator, ShieldAlert } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { RiskBandBadge, getBandVisual } from "@/components/risk/RiskBandBadge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";

const subscribeNoop = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 180) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function DeltaPill({ label, value }: { label: string; value: number | null }) {
  const positive = value !== null && value > 0;
  const negative = value !== null && value < 0;
  const formatted = value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
  return (
    <div className="bg-muted/40 rounded-lg border px-2.5 py-1.5 text-center">
      <div className="text-muted-foreground text-[10px] uppercase">{label}</div>
      <div
        className={`mt-0.5 inline-flex items-center justify-center gap-0.5 font-mono text-xs font-semibold tabular-nums ${
          positive
            ? "text-red-600 dark:text-red-400"
            : negative
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-foreground"
        }`}
      >
        {positive ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : null}
        {negative ? <ArrowDownRight className="h-3 w-3" aria-hidden="true" /> : null}
        <span>{formatted}</span>
      </div>
    </div>
  );
}

export function RiskHeroGauge({
  risk,
  newsOverlayEnabled = true,
  onToggleNewsOverlay,
}: {
  risk: RiskDashboardPayload;
  newsOverlayEnabled?: boolean;
  onToggleNewsOverlay?: (enabled: boolean) => void;
}) {
  const [uncontrolledIncludeNews, setUncontrolledIncludeNews] = React.useState(newsOverlayEnabled);
  const isMounted = useIsMounted();

  const includeNewsOverlay = onToggleNewsOverlay ? newsOverlayEnabled : uncontrolledIncludeNews;
  const displayedScore = includeNewsOverlay ? risk.current.compositeScore : risk.current.quantScore;
  const visual = getBandVisual(risk.current.band.name);
  const clampedAngle = Math.max(0, Math.min(180, (displayedScore / 10) * 180));
  const needleTip = polarToCartesian(110, 108, 72, clampedAngle);

  return (
    <Card className="flex flex-col justify-between">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Composite Crash Risk</span>
          </CardTitle>
          <RiskBandBadge band={risk.current.band.name} />
        </div>
        <CardDescription>
          0–10 composite across {risk.current.categories.length} pillars ({risk.current.asOfDate})
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Semi-circular Radial Gauge */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 220 128"
            className="h-32 w-full max-w-[230px]"
            role="img"
            aria-label={`Composite Crash Risk score ${displayedScore.toFixed(2)} out of 10 (${risk.current.band.name} Risk)`}
          >
            {/* Background band segments */}
            <path
              d={describeArc(110, 108, 86, 0, 54)}
              fill="none"
              stroke="#10b981"
              strokeWidth="12"
              strokeOpacity="0.24"
              strokeLinecap="round"
            />
            <path
              d={describeArc(110, 108, 86, 54, 90)}
              fill="none"
              stroke="#0ea5e9"
              strokeWidth="12"
              strokeOpacity="0.24"
            />
            <path
              d={describeArc(110, 108, 86, 90, 126)}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="12"
              strokeOpacity="0.26"
            />
            <path
              d={describeArc(110, 108, 86, 126, 153)}
              fill="none"
              stroke="#f97316"
              strokeWidth="12"
              strokeOpacity="0.28"
            />
            <path
              d={describeArc(110, 108, 86, 153, 180)}
              fill="none"
              stroke="#ef4444"
              strokeWidth="12"
              strokeOpacity="0.30"
              strokeLinecap="round"
            />

            {/* Active progress arc */}
            {clampedAngle > 1 ? (
              <path
                d={describeArc(110, 108, 86, 0, clampedAngle)}
                fill="none"
                stroke={visual.stroke}
                strokeWidth="12"
                strokeLinecap="round"
              />
            ) : null}

            {/* Needle & pivot */}
            <line
              x1="110"
              y1="108"
              x2={needleTip.x}
              y2={needleTip.y}
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="text-foreground"
            />
            <circle cx="110" cy="108" r="5" fill="currentColor" className="text-foreground" />

            <text x="18" y="124" className="fill-muted-foreground font-mono text-[10px]">
              0
            </text>
            <text x="194" y="124" className="fill-muted-foreground font-mono text-[10px]">
              10
            </text>
          </svg>

          <div className="-mt-3 text-center">
            <div
              data-testid="hero-displayed-score"
              className="font-mono text-4xl font-bold tracking-tight tabular-nums"
            >
              {displayedScore.toFixed(2)}
              <span className="text-muted-foreground text-base font-normal"> / 10</span>
            </div>
            <p className="text-muted-foreground mt-1 max-w-xs text-xs">
              {risk.current.band.summary}
            </p>
          </div>
        </div>

        {/* Quant-only vs With-news Switch (SPEC 2.8/2.10) */}
        <div className="bg-muted/35 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
          <div>
            <div className="font-medium">
              Quant:{" "}
              <span className="font-mono tabular-nums">{risk.current.quantScore.toFixed(2)}</span>
              {" · "}
              News:{" "}
              <span className="font-mono tabular-nums">
                {includeNewsOverlay
                  ? `${risk.current.newsOverlay >= 0 ? "+" : ""}${risk.current.newsOverlay.toFixed(2)}`
                  : "0.00"}
              </span>
            </div>
            <div className="text-muted-foreground text-[11px]">
              {includeNewsOverlay
                ? "Capped ±0.75 total · ±0.25/story"
                : "News overlay muted (Quant-only)"}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={includeNewsOverlay}
            data-testid="hero-news-toggle"
            onClick={() => {
              const next = !includeNewsOverlay;
              if (onToggleNewsOverlay) {
                onToggleNewsOverlay(next);
              } else {
                setUncontrolledIncludeNews(next);
              }
            }}
            className="hover:bg-muted cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors"
          >
            {includeNewsOverlay ? "With News" : "Quant Only"}
          </button>
        </div>

        {/* 1D / 1W / 1M Score Deltas */}
        <div className="grid grid-cols-3 gap-2">
          <DeltaPill label="1D Delta" value={risk.deltas.change1d} />
          <DeltaPill label="1W Delta" value={risk.deltas.change1w} />
          <DeltaPill label="1M Delta" value={risk.deltas.change1m} />
        </div>

        {/* Historical Composite Score Sparkline */}
        <div className="space-y-1">
          <div className="text-muted-foreground flex items-center justify-between text-[11px]">
            <span>30-Session Risk History</span>
            <Link
              href="/risk"
              className="text-foreground inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
            >
              <Calculator className="h-3 w-3" aria-hidden="true" />
              <span>Show the Math</span>
            </Link>
          </div>
          <div className="h-14 w-full min-w-0">
            {isMounted && risk.history.length > 1 ? (
              <ResponsiveContainer width="100%" height={56} minWidth={0}>
                <AreaChart data={risk.history} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                  <YAxis domain={[0, 10]} hide />
                  <Tooltip
                    formatter={(val) => [`${Number(val ?? 0).toFixed(2)} / 10`, "Risk"]}
                    labelFormatter={(lbl) => `Date: ${String(lbl)}`}
                    contentStyle={{ fontSize: "11px", borderRadius: "8px" }}
                  />
                  <Area
                    type="monotone"
                    dataKey="compositeScore"
                    stroke={visual.stroke}
                    fill={visual.stroke}
                    fillOpacity={0.16}
                    strokeWidth={1.75}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded border text-[11px]">
                Loading history...
              </div>
            )}
          </div>
          <p className="sr-only">
            Historical 30-session risk composite score chart, currently at{" "}
            {displayedScore.toFixed(2)} out of 10 ({risk.current.band.name} Risk).
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
