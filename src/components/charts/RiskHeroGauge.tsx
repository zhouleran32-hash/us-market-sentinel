"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Calculator, ShieldAlert } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { RiskBandBadge, getBandVisual } from "@/components/risk/RiskBandBadge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { formatAsOf, formatScore, formatScorePoints } from "@/lib/format";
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
  const positive = value !== null && value > 0.004;
  const negative = value !== null && value < -0.004;
  const formatted = value === null ? "N/A" : formatScore(value, { signed: true });
  return (
    <div className="bg-muted/40 rounded-lg border px-3 py-2 text-center">
      <div className="text-muted-foreground text-[13px]">{label}</div>
      <div
        className={`mt-1 inline-flex items-center justify-center gap-1 text-[15px] font-semibold tabular-nums ${
          positive
            ? "text-red-700 dark:text-red-300"
            : negative
              ? "text-emerald-700 dark:text-emerald-300"
              : "text-foreground"
        }`}
      >
        {positive ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        {negative ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        <span>{formatted}</span>
      </div>
      {positive || negative ? (
        <div
          className={`text-[12px] ${
            positive ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"
          }`}
        >
          {positive ? "higher risk" : "lower risk"}
        </div>
      ) : null}
    </div>
  );
}

export function RiskHeroGauge({
  risk,
  coreScore,
  newsOverlayEnabled = true,
  onToggleNewsOverlay,
}: {
  risk: RiskDashboardPayload;
  coreScore?: number | null;
  newsOverlayEnabled?: boolean;
  onToggleNewsOverlay?: (enabled: boolean) => void;
}) {
  const [uncontrolledIncludeNews, setUncontrolledIncludeNews] = React.useState(newsOverlayEnabled);
  const isMounted = useIsMounted();

  const includeNewsOverlay = onToggleNewsOverlay ? newsOverlayEnabled : uncontrolledIncludeNews;
  const displayedScore = includeNewsOverlay ? risk.current.compositeScore : risk.current.quantScore;
  const resolvedCoreScore = coreScore ?? risk.coreScore ?? null;
  const visual = getBandVisual(risk.current.band.name);
  const clampedAngle = Math.max(0, Math.min(180, (displayedScore / 10) * 180));
  const needleTip = polarToCartesian(110, 108, 72, clampedAngle);

  return (
    <Card className="flex flex-col justify-between">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldAlert
            className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300"
            aria-hidden="true"
          />
          <span>Composite Crash Risk</span>
        </CardTitle>
        <div className="pt-1">
          <RiskBandBadge band={risk.current.band.name} />
        </div>
        <CardDescription>
          Scale 0 to 10 across {risk.current.categories.length} pillars · Data as of{" "}
          {formatAsOf(risk.current.asOfDate)}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Semi-circular Radial Gauge */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 220 128"
            className="h-32 w-full max-w-[230px]"
            role="img"
            aria-label={`Composite Crash Risk score ${formatScore(displayedScore)} out of 10 (${risk.current.band.name} Risk)`}
          >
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

            {clampedAngle > 1 ? (
              <path
                d={describeArc(110, 108, 86, 0, clampedAngle)}
                fill="none"
                stroke={visual.stroke}
                strokeWidth="12"
                strokeLinecap="round"
              />
            ) : null}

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

            <text x="16" y="124" className="fill-muted-foreground text-[12px] tabular-nums">
              0
            </text>
            <text x="192" y="124" className="fill-muted-foreground text-[12px] tabular-nums">
              10
            </text>
          </svg>

          <div className="-mt-2 text-center">
            <div
              data-testid="hero-displayed-score"
              className="text-[48px] leading-none font-bold tracking-tight tabular-nums"
            >
              {formatScore(displayedScore)}
              <span className="text-muted-foreground ml-1.5 text-[18px] font-medium">/ 10</span>
            </div>
            <p className="text-muted-foreground mt-2 max-w-[32ch] text-[15px] leading-[1.5]">
              {risk.current.band.summary}
            </p>
          </div>
        </div>

        {/* SPEC 2.16 #7: Two labeled stats + "Include news" switch */}
        <div className="bg-muted/35 space-y-3 rounded-xl border p-3.5">
          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <div className="text-muted-foreground text-[13px]">Rules-based score</div>
              <div className="text-[16px] font-semibold">
                {formatScore(risk.current.quantScore)}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground text-[13px]">News adjustment</div>
              <div className="text-[16px] font-semibold">
                {includeNewsOverlay
                  ? formatScore(risk.current.newsOverlay, { signed: true })
                  : "0.00"}
                <span className="text-muted-foreground ml-1 text-[13px] font-normal">
                  (limit ±0.75)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t pt-2.5">
            <span className="text-[14px] font-medium">Include news</span>
            <button
              type="button"
              role="switch"
              aria-checked={includeNewsOverlay}
              aria-label="Include news"
              data-testid="hero-news-toggle"
              onClick={() => {
                const next = !includeNewsOverlay;
                if (onToggleNewsOverlay) {
                  onToggleNewsOverlay(next);
                } else {
                  setUncontrolledIncludeNews(next);
                }
              }}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors ${
                includeNewsOverlay
                  ? "border-sky-600/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${includeNewsOverlay ? "bg-sky-500" : "bg-muted-foreground"}`}
              />
              <span>{includeNewsOverlay ? "On" : "Off"}</span>
            </button>
          </div>
        </div>

        {/* SPEC 2.16 #9: Composite vs Core Score comparison */}
        {resolvedCoreScore !== null ? (
          <div className="bg-muted/25 space-y-2 rounded-xl border p-3.5">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div>
                <div className="text-muted-foreground text-[13px]">Live composite</div>
                <div className="text-[16px] font-semibold">
                  {formatScore(risk.current.compositeScore)} / 10
                </div>
              </div>
              <div>
                <div className="text-muted-foreground text-[13px]">Core historical score</div>
                <div className="text-[16px] font-semibold">
                  {formatScore(resolvedCoreScore)} / 10
                </div>
              </div>
            </div>
            <p className="text-muted-foreground text-[13px] leading-[1.45]">
              Live composite uses every indicator. Core uses only indicators with 25+ years of
              history, which is what the probabilities are calibrated on.
            </p>
          </div>
        ) : null}

        {/* 1D / 1W / 1M Score Deltas */}
        <div className="grid grid-cols-3 gap-2">
          <DeltaPill label="1 day" value={risk.deltas.change1d} />
          <DeltaPill label="1 week" value={risk.deltas.change1w} />
          <DeltaPill label="1 month" value={risk.deltas.change1m} />
        </div>

        <DetailsToggle label="30-session history & math">
          <div className="space-y-2 pt-1">
            <div className="text-muted-foreground flex items-center justify-between text-[13px]">
              <span>30-session composite trend</span>
              <Link
                href="/risk"
                className="text-foreground inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show the math</span>
              </Link>
            </div>
            <div className="h-16 w-full min-w-0">
              {isMounted && risk.history.length > 1 ? (
                <ResponsiveContainer width="100%" height={64} minWidth={0}>
                  <AreaChart data={risk.history} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                    <YAxis domain={[0, 10]} hide />
                    <Tooltip
                      formatter={(val) => [`${formatScore(Number(val ?? 0))} / 10`, "Risk"]}
                      labelFormatter={(lbl) => `Date: ${formatAsOf(String(lbl))}`}
                      contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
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
                <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center rounded border text-[13px]">
                  Loading history...
                </div>
              )}
            </div>
          </div>
        </DetailsToggle>

        <p className="sr-only">
          Composite crash risk is {formatScore(displayedScore)} out of 10 ({risk.current.band.name}{" "}
          Risk), rules-based score {formatScore(risk.current.quantScore)} plus news adjustment{" "}
          {formatScorePoints(includeNewsOverlay ? risk.current.newsOverlay : 0, { signed: true })}.
        </p>
      </CardContent>
    </Card>
  );
}
