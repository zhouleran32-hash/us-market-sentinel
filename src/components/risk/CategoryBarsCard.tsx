"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent, formatScore, formatScorePoints } from "@/lib/format";
import type { ScoredCategoryDetail } from "@/lib/risk/scoring";

function getBarColorClass(score: number | null): string {
  if (score === null) return "bg-muted-foreground/30";
  if (score < 3) return "bg-emerald-600 dark:bg-emerald-400";
  if (score < 5) return "bg-sky-600 dark:bg-sky-400";
  if (score < 7) return "bg-amber-600 dark:bg-amber-400";
  if (score < 8.5) return "bg-orange-600 dark:bg-orange-400";
  return "bg-red-600 dark:bg-red-400";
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
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Layers
                className="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              <span>9 Risk Pillars (0 to 10)</span>
            </CardTitle>
            <CardDescription>
              Uniform breakdown of pillar risk scores, weights, and points added to composite
            </CardDescription>
          </div>
          <Link
            href="/risk"
            className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 text-[14px] underline underline-offset-4"
          >
            <span>Full Math &amp; Pillars</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* SPEC 2.16 #4: One consistent row template for all 9 pillars */}
        {categories.map((cat) => {
          const widthPct = cat.score10 !== null ? Math.min(100, Math.max(0, cat.score10 * 10)) : 0;
          return (
            <div key={cat.id} className="space-y-1.5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/risk#${cat.id}`}
                      className="text-[15px] leading-snug font-medium underline-offset-4 hover:underline"
                    >
                      {cat.label}
                    </Link>
                    {cat.lowConfidence ? (
                      <Badge
                        variant="warning"
                        title="Under 50% of indicators fresh; pillar weight halved"
                      >
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Half weight</span>
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-[14px] tabular-nums">
                    weight {formatPercent(cat.effectiveWeightPct, { decimals: 0 })} · adds{" "}
                    {formatScorePoints(cat.weightedContributionPts)}
                  </div>
                </div>

                <div className="text-[20px] leading-tight font-bold tabular-nums">
                  {cat.score10 !== null ? formatScore(cat.score10) : "N/A"}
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
          <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-[14px]">
            <span className="font-medium">Multi-pillar adjustments</span>
            <div className="flex items-center gap-4 font-semibold tabular-nums">
              {confluenceAdj > 0 ? (
                <span className="text-red-700 dark:text-red-300">
                  Confluence +{formatScorePoints(confluenceAdj)}
                </span>
              ) : null}
              {reliefAdj < 0 ? (
                <span className="text-emerald-700 dark:text-emerald-300">
                  Relief {formatScorePoints(reliefAdj)}
                </span>
              ) : null}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
