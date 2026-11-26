"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Flame } from "lucide-react";
import { RiskStatusPill } from "@/components/risk/RiskStatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/DetailModeContext";
import { formatIndicatorValue, formatNumber, formatScorePoints } from "@/lib/format";
import type { ScoredIndicatorDetail } from "@/lib/risk/scoring";

export function TopContributorsCard({ indicators }: { indicators: ScoredIndicatorDetail[] }) {
  const top5 = [...indicators]
    .filter((i) => i.isAvailable && i.rawRisk01 !== null)
    .sort((a, b) => b.contributionPts - a.contributionPts)
    .slice(0, 5);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Flame
                className="h-5 w-5 shrink-0 text-orange-700 dark:text-orange-300"
                aria-hidden="true"
              />
              <span>Top 5 Risk Contributors</span>
            </CardTitle>
            <CardDescription>
              Indicators adding the most score points to the composite today
            </CardDescription>
          </div>
          <Link
            href="/risk#show-the-math"
            className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 text-[14px] underline underline-offset-4"
          >
            <span>Inspect All</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="divide-y">
        {top5.map((ind, idx) => (
          <div
            key={ind.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3 first:pt-1 last:pb-1"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-[14px] font-medium tabular-nums">
                  {idx + 1}.
                </span>
                <span className="truncate text-[15px] font-semibold" title={ind.label}>
                  {ind.label}
                </span>
                <InfoTooltip
                  ariaLabel={`Details for ${ind.label}`}
                  text={`Warning threshold ${formatIndicatorValue(ind.warning, ind.unit)} · Risk score ${formatNumber(ind.rawRisk01, { decimals: 2 })} out of 1.00.`}
                />
              </div>
              <div className="text-muted-foreground text-[14px] tabular-nums">
                Now {formatIndicatorValue(ind.value, ind.unit)}
                {ind.percentileRisk !== null
                  ? ` · ${Math.round(ind.percentileRisk * 100)}th percentile`
                  : ""}
              </div>
            </div>

            <div className="text-right tabular-nums">
              <RiskStatusPill
                riskDelta={ind.contributionPts}
                tone="amber"
                valueText={formatScorePoints(ind.contributionPts, { signed: true })}
                showDirectionWords={false}
              />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
