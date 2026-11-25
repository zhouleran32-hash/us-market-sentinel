"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Flame } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ScoredIndicatorDetail } from "@/lib/risk/scoring";

export function TopContributorsCard({ indicators }: { indicators: ScoredIndicatorDetail[] }) {
  const top5 = [...indicators]
    .filter((i) => i.isAvailable && i.rawRisk01 !== null)
    .sort((a, b) => b.contributionPts - a.contributionPts)
    .slice(0, 5);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Flame className="h-4 w-4 text-orange-500" aria-hidden="true" />
            <span>Top 5 Risk Contributors</span>
          </CardTitle>
          <Link
            href="/risk#show-the-math"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs underline underline-offset-4"
          >
            <span>Inspect All</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <CardDescription>
          Indicators adding the most score points to the composite today
        </CardDescription>
      </CardHeader>
      <CardContent className="divide-y text-xs">
        {top5.map((ind, idx) => (
          <div
            key={ind.id}
            className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground font-mono">#{idx + 1}</span>
                <span className="truncate font-medium">{ind.label}</span>
              </div>
              <div className="text-muted-foreground mt-0.5 font-mono text-[11px] tabular-nums">
                {ind.value !== null ? ind.value.toFixed(2) : "N/A"} {ind.unit} ·{" "}
                {ind.percentileRisk !== null
                  ? `${Math.round(ind.percentileRisk * 100)}th pct`
                  : "—"}{" "}
                · warn {ind.warning}
              </div>
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums">
              <div className="font-semibold text-amber-600 dark:text-amber-300">
                +{ind.contributionPts.toFixed(3)} pts
              </div>
              <div className="text-muted-foreground text-[10px]">
                risk {ind.rawRisk01 !== null ? ind.rawRisk01.toFixed(2) : "—"}
              </div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
