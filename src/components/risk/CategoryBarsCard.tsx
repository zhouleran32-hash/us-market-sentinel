"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ScoredCategoryDetail } from "@/lib/risk/scoring";

function getBarColorClass(score: number | null): string {
  if (score === null) return "bg-muted-foreground/30";
  if (score < 3) return "bg-emerald-500";
  if (score < 5) return "bg-sky-500";
  if (score < 7) return "bg-amber-500";
  if (score < 8.5) return "bg-orange-500";
  return "bg-red-500";
}

export function CategoryBarsCard({
  categories,
  confluenceAdj,
  reliefAdj,
}: {
  categories: ScoredCategoryDetail[];
  confluenceAdj: number;
  reliefAdj: number;
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>9 Risk Pillars (0–10)</span>
            </CardTitle>
            <CardDescription className="mt-0.5">
              Weighted category scores, effective weights, and confluence/relief status
            </CardDescription>
          </div>
          <Link
            href="/risk"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs underline underline-offset-4"
          >
            <span>Full Math &amp; Pillars</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {categories.map((cat) => {
          const widthPct = cat.score10 !== null ? Math.min(100, Math.max(0, cat.score10 * 10)) : 0;
          return (
            <div key={cat.id} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <Link
                    href={`/risk#${cat.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {cat.label}
                  </Link>
                  {cat.lowConfidence ? (
                    <Badge variant="warning" title="Under 50% indicators fresh; weight halved">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      <span>Low Conf. (½ wt)</span>
                    </Badge>
                  ) : null}
                </div>

                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span className="text-muted-foreground text-[11px]">
                    wt {cat.effectiveWeightPct.toFixed(1)}% · +
                    {cat.weightedContributionPts.toFixed(2)} pts
                  </span>
                  <span className="w-12 text-right font-semibold">
                    {cat.score10 !== null ? cat.score10.toFixed(2) : "N/A"}
                  </span>
                </div>
              </div>

              <div
                className="bg-muted h-2 w-full overflow-hidden rounded-full"
                role="progressbar"
                aria-label={`${cat.label} score`}
                aria-valuenow={cat.score10 ?? 0}
                aria-valuemin={0}
                aria-valuemax={10}
              >
                <div
                  className={`h-full rounded-full transition-all ${getBarColorClass(cat.score10)}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}

        {(confluenceAdj !== 0 || reliefAdj !== 0) && (
          <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
            <span className="font-medium">Multi-Pillar Adjustments</span>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              {confluenceAdj > 0 ? (
                <span className="text-red-600 dark:text-red-400">
                  Confluence +{confluenceAdj.toFixed(1)}
                </span>
              ) : null}
              {reliefAdj < 0 ? (
                <span className="text-emerald-600 dark:text-emerald-400">
                  Relief {reliefAdj.toFixed(1)}
                </span>
              ) : null}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
