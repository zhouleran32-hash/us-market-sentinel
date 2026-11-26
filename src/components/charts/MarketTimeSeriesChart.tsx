"use client";

import * as React from "react";
import { AreaSeries, ColorType, createChart, type IChartApi, type Time } from "lightweight-charts";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAsOf, formatIndicatorValue, formatPercent } from "@/lib/format";

const CHART_SERIES_OPTIONS = [
  { id: "yahoo:^GSPC", label: "S&P 500", unit: "index points" },
  { id: "yahoo:QQQ", label: "QQQ (Nasdaq-100)", unit: "USD" },
  { id: "cboe:VIX", label: "CBOE VIX", unit: "points" },
  { id: "yahoo:^TNX", label: "10-Year Yield", unit: "%" },
  { id: "fred:BAMLH0A0HYM2", label: "HY Credit Spread", unit: "bps" },
] as const;

const RANGE_OPTIONS = ["1M", "6M", "1Y", "5Y", "MAX"] as const;

interface SeriesResponse {
  series: {
    seriesId: string;
    name: string;
    unit: string;
    sourceName: string;
    sourceUrl: string;
    isDelayed: boolean;
  };
  range: string;
  points: Array<{ time: string; value: number }>;
}

export function MarketTimeSeriesChart({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [selectedId, setSelectedId] = React.useState<string>("yahoo:^GSPC");
  const [range, setRange] = React.useState<(typeof RANGE_OPTIONS)[number]>("1Y");
  const [data, setData] = React.useState<SeriesResponse | null>(null);
  const [loadedKey, setLoadedKey] = React.useState<string>("");
  const [isDark, setIsDark] = React.useState(true);

  const requestKey = `${selectedId}:${range}:${refreshSignal}`;
  const loading = loadedKey !== requestKey;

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
    let active = true;
    fetch(`/api/series/${encodeURIComponent(selectedId)}?range=${range}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: SeriesResponse | null) => {
        if (active) setData(json);
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey);
      });
    return () => {
      active = false;
    };
  }, [selectedId, range, refreshSignal, requestKey]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !data || data.points.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 300,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: isDark ? "#cbd5e1" : "#334155",
        fontFamily: "var(--font-inter), ui-sans-serif, system-ui, sans-serif",
      },
      grid: {
        vertLines: { color: isDark ? "rgba(51, 65, 85, 0.35)" : "rgba(226, 232, 240, 0.8)" },
        horzLines: { color: isDark ? "rgba(51, 65, 85, 0.35)" : "rgba(226, 232, 240, 0.8)" },
      },
      rightPriceScale: {
        borderColor: isDark ? "#1e293b" : "#e2e8f0",
      },
      timeScale: {
        borderColor: isDark ? "#1e293b" : "#e2e8f0",
      },
    });
    chartRef.current = chart;

    const series = chart.addSeries(AreaSeries, {
      lineColor: "#0284c7",
      topColor: isDark ? "rgba(56, 189, 248, 0.28)" : "rgba(14, 165, 233, 0.22)",
      bottomColor: "rgba(56, 189, 248, 0.0)",
      lineWidth: 2,
    });

    series.setData(
      data.points.map((pt) => ({
        time: pt.time as Time,
        value: pt.value,
      }))
    );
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
  }, [data, isDark]);

  const firstPt = data?.points[0];
  const lastPt = data?.points[data.points.length - 1];
  const pctChange =
    firstPt && lastPt && firstPt.value !== 0
      ? ((lastPt.value - firstPt.value) / Math.abs(firstPt.value)) * 100
      : null;

  return (
    <Card className="lg:col-span-8">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            {/* Title alone on line 1, badge cleanly below */}
            <CardTitle>{data?.series.name ?? "Market Time Series"}</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {data?.series.isDelayed ? <Badge variant="info">15m delayed</Badge> : null}
              {lastPt ? (
                <Badge variant="outline">Data as of {formatAsOf(lastPt.time)}</Badge>
              ) : null}
            </div>
            <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              {lastPt ? (
                <span>
                  Latest:{" "}
                  <strong className="text-foreground">
                    {formatIndicatorValue(lastPt.value, data?.series.unit ?? "")}
                  </strong>
                  {pctChange !== null ? (
                    <span
                      className={
                        pctChange >= 0
                          ? "ml-2 font-semibold text-emerald-700 dark:text-emerald-300"
                          : "ml-2 font-semibold text-red-700 dark:text-red-300"
                      }
                    >
                      {formatPercent(pctChange, { decimals: 2, signed: true })} ({range})
                    </span>
                  ) : null}
                </span>
              ) : (
                <span>Select a series to inspect historical bars</span>
              )}
              {data?.series.sourceUrl ? (
                <a
                  href={data.series.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
                >
                  <span>{data.series.sourceName}</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </CardDescription>
          </div>

          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Chart range">
            {RANGE_OPTIONS.map((r) => (
              <Button
                key={r}
                type="button"
                size="sm"
                variant={range === r ? "default" : "outline"}
                onClick={() => setRange(r)}
                className="h-8 px-2.5 text-sm tabular-nums"
              >
                {r}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2" role="group" aria-label="Series selector">
          {CHART_SERIES_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              size="sm"
              variant={selectedId === opt.id ? "secondary" : "ghost"}
              onClick={() => setSelectedId(opt.id)}
              className="h-8 px-3 text-sm"
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="bg-muted/40 flex h-[300px] items-center justify-center rounded-lg border text-[15px]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading chart data...</span>
          </div>
        ) : !data || data.points.length === 0 ? (
          <div className="bg-muted/30 text-muted-foreground flex h-[300px] flex-col items-center justify-center gap-2 rounded-lg border p-6 text-center text-[15px]">
            <p className="text-foreground font-medium">No stored bars for this series yet</p>
            <p className="max-w-md text-[14px]">
              {selectedId.startsWith("fred:")
                ? "Add FRED_API_KEY in .env.local and sync to chart official Federal Reserve series."
                : "Click Sync Live Data at the top of the page to populate market bars into SQLite."}
            </p>
          </div>
        ) : (
          <div>
            <div ref={containerRef} className="w-full" />
            <p className="sr-only">
              {data.series.name} chart over {range}: {data.points.length} observations from{" "}
              {firstPt?.time} ({firstPt?.value}) to {lastPt?.time} ({lastPt?.value}).
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
