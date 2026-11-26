"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { RiskHeroGauge } from "@/components/charts/RiskHeroGauge";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { CategoryBarsCard } from "@/components/risk/CategoryBarsCard";
import { ShowTheMathPanel } from "@/components/risk/ShowTheMathPanel";
import { WhatChangedWaterfall } from "@/components/risk/WhatChangedWaterfall";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/DetailModeContext";
import {
  formatAsOf,
  formatIndicatorValue,
  formatNumber,
  formatPercent,
  formatScore,
  formatScorePoints,
} from "@/lib/format";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import { summarizeRiskPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

function riskBarToneClass(risk01: number | null): string {
  if (risk01 === null) return "bg-muted-foreground/30";
  if (risk01 < 0.35) return "bg-emerald-600 dark:bg-emerald-400";
  if (risk01 < 0.65) return "bg-amber-600 dark:bg-amber-400";
  return "bg-red-600 dark:bg-red-400";
}

export function RiskBreakdownClient({
  initialRisk,
  timezone,
}: {
  initialRisk: RiskDashboardPayload;
  timezone: DisplayTimezone;
}) {
  const [risk, setRisk] = React.useState<RiskDashboardPayload>(initialRisk);
  const [refreshing, setRefreshing] = React.useState(false);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/risk", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as RiskDashboardPayload;
        setRisk(json);
      }
    } finally {
      setRefreshing(false);
    }
  }

  const topPillar = [...risk.current.categories].sort(
    (a, b) => (b.score10 ?? -1) - (a.score10 ?? -1)
  )[0];
  const todaySummary = summarizeRiskPage({
    compositeScore: risk.current.compositeScore,
    quantScore: risk.current.quantScore,
    newsOverlay: risk.current.newsOverlay,
    topPillarLabel: topPillar?.label ?? "Risk Pillars",
    topPillarScore: topPillar?.score10 ?? null,
  });

  return (
    <div className="space-y-6">
      <PageHeaderSummary
        title="Risk Breakdown & Audit"
        subtitle={`Scoring across ${risk.current.categories.length} pillars, normalization thresholds, and hand-checkable contributions.`}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Recalculate</span>
            </Button>
            <Link
              href="/settings"
              className="bg-primary text-primary-foreground inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-[14px] font-medium transition-opacity hover:opacity-90"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>Edit Weights</span>
            </Link>
          </>
        }
        todaySummary={todaySummary}
      />

      {/* Top Row: Gauge + 9 Pillars */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <RiskHeroGauge risk={risk} />
        </div>
        <div className="lg:col-span-7">
          <CategoryBarsCard
            categories={risk.current.categories}
            confluenceAdj={risk.current.confluenceAdj}
            reliefAdj={risk.current.reliefAdj}
          />
        </div>
      </div>

      {/* Full-width Waterfall */}
      <WhatChangedWaterfall risk={risk} />

      {/* SPEC 2.16 #8: Detailed Pillar Lists — header row, aligned columns, small risk bar, one Data as of per pillar, items-start */}
      <section
        aria-label="Detailed risk categories"
        className="grid items-start gap-6 lg:grid-cols-2"
      >
        {risk.current.categories.map((cat) => {
          const datedInds = cat.indicators
            .map((i) => i.asOfUtc)
            .filter((d): d is string => Boolean(d))
            .sort();
          const pillarLatestAsOf = datedInds.at(-1) ?? risk.current.asOfDate;

          return (
            <Card key={cat.id} id={cat.id}>
              <CardHeader>
                {/* Title never shares line with badges */}
                <CardTitle>{cat.label}</CardTitle>
                <div className="flex flex-wrap items-center gap-2 pt-1 tabular-nums">
                  <Badge variant="outline">
                    Score {cat.score10 !== null ? `${formatScore(cat.score10)} / 10` : "N/A"}
                  </Badge>
                  <Badge variant="default">
                    Weight {formatPercent(cat.effectiveWeightPct, { decimals: 1 })} (base{" "}
                    {cat.baseWeightPct}%)
                  </Badge>
                  <Badge variant="outline">
                    {cat.freshCount} of {cat.totalCount} fresh
                  </Badge>
                  {cat.lowConfidence ? <Badge variant="warning">Half weight</Badge> : null}
                </div>
                <CardDescription>
                  Data as of {formatAsOf(pillarLatestAsOf, timezone)}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3">
                {/* Explicit aligned column header on desktop */}
                <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_96px_116px_112px] items-center gap-3 border-b pb-2 text-[13px] font-semibold sm:grid">
                  <span>Indicator</span>
                  <span className="text-right">Value</span>
                  <span>Risk 0 to 1</span>
                  <span className="text-right">Adds points</span>
                </div>

                <div className="divide-y">
                  {cat.indicators.map((ind) => {
                    const riskVal = ind.rawRisk01;
                    const barPct = riskVal !== null ? Math.round(riskVal * 100) : 0;

                    return (
                      <div
                        key={ind.id}
                        className="grid grid-cols-1 items-center gap-2 py-3 first:pt-1 last:pb-1 sm:grid-cols-[minmax(0,1fr)_96px_116px_112px] sm:gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[15px] font-medium" title={ind.label}>
                              {ind.label}
                            </span>
                            <InfoTooltip
                              ariaLabel={`Details for ${ind.label}`}
                              text={`${ind.explain} (Data as of ${ind.asOfUtc ? formatAsOf(ind.asOfUtc, timezone) : ind.statusReason})`}
                            />
                          </div>
                          <p
                            className="text-muted-foreground truncate text-[13px]"
                            title={ind.explain}
                          >
                            {ind.explain}
                          </p>
                        </div>

                        <div className="text-[14px] font-semibold tabular-nums sm:text-right">
                          <span className="text-muted-foreground mr-2 font-normal sm:hidden">
                            Value:
                          </span>
                          {formatIndicatorValue(ind.value, ind.unit)}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
                            <span className="text-muted-foreground sm:hidden">Risk 0 to 1</span>
                            <span className="font-medium">
                              {riskVal !== null
                                ? formatNumber(riskVal, { decimals: 2 })
                                : "Dropped"}
                            </span>
                          </div>
                          <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
                            <div
                              className={`h-full rounded-full ${riskBarToneClass(riskVal)}`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="text-[14px] font-semibold text-amber-800 tabular-nums sm:text-right dark:text-amber-300">
                          <span className="text-muted-foreground mr-2 font-normal sm:hidden">
                            Adds:
                          </span>
                          {formatScorePoints(ind.contributionPts, { signed: true })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Hand-checkable Math Audit Table */}
      <ShowTheMathPanel risk={risk.current} defaultExpanded={true} />
    </div>
  );
}
