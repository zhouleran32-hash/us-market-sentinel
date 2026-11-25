"use client";

import * as React from "react";
import {
  AreaSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  PriceScaleMode,
  type IChartApi,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { EpisodeWithComparison } from "@/lib/risk/history-cache";

function snapToNearestBarTime(datesAsc: string[], targetDate: string): string | null {
  if (datesAsc.length === 0) return null;
  let lo = 0;
  let hi = datesAsc.length - 1;
  let best = datesAsc[0]!;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = datesAsc[mid]!;
    if (d <= targetDate) {
      best = d;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function LongHistorySpxChart({
  spxPoints,
  episodes,
}: {
  spxPoints: Array<{ time: string; value: number }>;
  episodes: EpisodeWithComparison[];
}) {
  const [logScale, setLogScale] = React.useState(true);
  const [isDark, setIsDark] = React.useState(true);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<IChartApi | null>(null);

  React.useEffect(() => {
    const checkDark = () => setIsDark(document.documentElement.classList.contains("dark"));
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || spxPoints.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: isDark ? "#94a3b8" : "#475569",
        fontFamily: "var(--font-mono), monospace",
      },
      grid: {
        vertLines: { color: isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)" },
        horzLines: { color: isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.08)" },
      },
      rightPriceScale: {
        mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        borderColor: isDark ? "rgba(148,163,184,0.2)" : "rgba(15,23,42,0.15)",
      },
      timeScale: {
        borderColor: isDark ? "rgba(148,163,184,0.2)" : "rgba(15,23,42,0.15)",
      },
    });
    chartRef.current = chart;

    const series = chart.addSeries(AreaSeries, {
      lineColor: "#0ea5e9",
      topColor: "rgba(14, 165, 233, 0.28)",
      bottomColor: "rgba(14, 165, 233, 0.02)",
      lineWidth: 2,
    });

    const dedupMap = new Map<string, number>();
    for (const pt of spxPoints) {
      dedupMap.set(pt.time, pt.value);
    }
    const sortedBars = Array.from(dedupMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, value]) => ({ time: time as Time, value }));

    series.setData(sortedBars);

    // Attach markers for S&P >= 15% drawdown peaks & troughs
    const barDates = sortedBars.map((b) => String(b.time));
    const minDate = barDates[0] ?? "1950-01-01";
    const markers: SeriesMarker<Time>[] = [];
    for (const ep of episodes) {
      if (ep.sourceBasis !== "spx_daily" || ep.peakDate < minDate) continue;
      const peakBar = snapToNearestBarTime(barDates, ep.peakDate);
      const troughBar = snapToNearestBarTime(barDates, ep.troughDate);
      if (peakBar) {
        markers.push({
          time: peakBar as Time,
          position: "aboveBar",
          color: "#f59e0b",
          shape: "arrowDown",
          text: `Peak ${ep.peakDate.slice(0, 4)}`,
        });
      }
      if (troughBar) {
        markers.push({
          time: troughBar as Time,
          position: "belowBar",
          color: "#ef4444",
          shape: "arrowUp",
          text: `${ep.depthPct.toFixed(0)}%`,
        });
      }
    }

    markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    if (markers.length > 0) {
      createSeriesMarkers(series, markers);
    }

    chart.timeScale().fitContent();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && chartRef.current) {
        chartRef.current.applyOptions({ width: Math.floor(entry.contentRect.width) });
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [spxPoints, episodes, logScale, isDark]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>S&amp;P 500 Long-History Crash Map (1950–Present)</span>
            </CardTitle>
            <CardDescription className="mt-0.5">
              Amber arrows mark cycle peaks; red arrows mark troughs for detected ≥15% drawdowns
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={logScale ? "default" : "outline"}
              onClick={() => setLogScale(true)}
            >
              Log Scale
            </Button>
            <Button
              type="button"
              size="sm"
              variant={!logScale ? "default" : "outline"}
              onClick={() => setLogScale(false)}
            >
              Linear
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div
          ref={containerRef}
          className="w-full min-w-0"
          role="img"
          aria-label="S&P 500 historical price chart with >=15% crash peak and trough markers"
        />
        <p className="sr-only">
          Long-history S&amp;P 500 price chart spanning {spxPoints[0]?.time ?? "1950"} through{" "}
          {spxPoints.at(-1)?.time ?? "present"} with crash peak and trough event markers.
        </p>
      </CardContent>
    </Card>
  );
}
