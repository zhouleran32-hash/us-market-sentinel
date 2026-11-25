"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { RiskHeroGauge } from "@/components/charts/RiskHeroGauge";
import { CategoryBarsCard } from "@/components/risk/CategoryBarsCard";
import { ShowTheMathPanel } from "@/components/risk/ShowTheMathPanel";
import { WhatChangedWaterfall } from "@/components/risk/WhatChangedWaterfall";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Risk Breakdown &amp; Audit</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Transparent 0–10 scoring across {risk.current.categories.length} pillars, normalization
            thresholds, and hand-checkable contributions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Recalculate</span>
          </Button>
          <Link
            href="/settings"
            className="bg-primary text-primary-foreground inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-opacity hover:opacity-90"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Edit Weights</span>
          </Link>
        </div>
      </div>

      {/* Top Grid: Gauge + Category Bars + Waterfall */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <RiskHeroGauge risk={risk} />
        </div>
        <div className="lg:col-span-4">
          <CategoryBarsCard
            categories={risk.current.categories}
            confluenceAdj={risk.current.confluenceAdj}
            reliefAdj={risk.current.reliefAdj}
          />
        </div>
        <div className="lg:col-span-4">
          <WhatChangedWaterfall risk={risk} />
        </div>
      </div>

      {/* Detailed Pillar Cards */}
      <section aria-label="Detailed risk categories" className="grid gap-4 md:grid-cols-2">
        {risk.current.categories.map((cat) => (
          <Card key={cat.id} id={cat.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{cat.label}</CardTitle>
                  <CardDescription className="text-xs">
                    Base {cat.baseWeightPct}% → Effective {cat.effectiveWeightPct.toFixed(1)}% ·
                    Fresh {cat.freshCount}/{cat.totalCount}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  {cat.lowConfidence ? <Badge variant="warning">½ Weight (Low Conf.)</Badge> : null}
                  <div className="font-mono text-xl font-bold tabular-nums">
                    {cat.score10 !== null ? cat.score10.toFixed(2) : "N/A"}
                    <span className="text-muted-foreground text-xs font-normal"> / 10</span>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="divide-y text-xs">
              {cat.indicators.map((ind) => (
                <div key={ind.id} className="space-y-1 py-2 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium">{ind.label}</div>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span>
                        {ind.value !== null ? `${ind.value.toFixed(2)} ${ind.unit}` : "N/A"}
                      </span>
                      <Badge variant={ind.isAvailable ? "outline" : "warning"}>
                        {ind.rawRisk01 !== null ? `risk ${ind.rawRisk01.toFixed(2)}` : "Dropped"}
                      </Badge>
                      <span className="font-semibold text-amber-600 dark:text-amber-300">
                        +{ind.contributionPts.toFixed(3)}
                      </span>
                    </div>
                  </div>
                  <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>{ind.explain}</span>
                    <span className="font-mono tabular-nums">
                      {ind.asOfUtc
                        ? formatDisplayTime(ind.asOfUtc, timezone, false)
                        : ind.statusReason}
                    </span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>

      {/* Hand-checkable Math Audit Table */}
      <ShowTheMathPanel risk={risk.current} defaultExpanded={true} />
    </div>
  );
}
