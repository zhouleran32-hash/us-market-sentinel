"use client";

import * as React from "react";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatIndicatorValue,
  formatNumber,
  formatPercent,
  formatScore,
  formatScorePoints,
} from "@/lib/format";
import type { CompositeRiskResult } from "@/lib/risk/scoring";

function fmt(val: number | null, decimals = 2): string {
  if (val === null) return "N/A";
  return formatNumber(val, { decimals });
}

export function ShowTheMathPanel({
  risk,
  defaultExpanded = true,
}: {
  risk: CompositeRiskResult;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);

  const sumIndContributions = risk.indicators.reduce((acc, i) => acc + i.contributionPts, 0);
  const sumCatContributions = risk.categories.reduce(
    (acc, c) => acc + c.weightedContributionPts,
    0
  );

  return (
    <Card id="show-the-math">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Show the Math (Reproducible Audit)</span>
            </CardTitle>
            <CardDescription>
              Every digit checks out by hand from{" "}
              <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[13px]">
                min(1, 0.7×percentile + 0.3×threshold + velocityAddon)
              </code>
              .
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="hover:bg-muted inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-[14px] font-medium transition-colors"
            aria-expanded={expanded}
          >
            <span>{expanded ? "Hide Full Table" : "Expand Full Math"}</span>
            {expanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="bg-muted/40 grid gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <div className="text-muted-foreground text-[13px]">1. Weighted Pillars Sum</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {formatNumber(sumCatContributions, { decimals: 3 })}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
              {risk.indicators.filter((i) => i.isAvailable).length} indicators total{" "}
              {formatScorePoints(sumIndContributions)}
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[13px]">2. Confluence Rule</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {formatScore(risk.confluenceAdj, { signed: true })}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
              {risk.highCategoriesCount} pillars at 7.0 or higher
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[13px]">3. Relief Rule</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {formatScore(risk.reliefAdj, { signed: true })}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
              {risk.lowCategoriesCount} pillars at 4.0 or lower
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[13px]">4. Rules-Based Score</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {formatScore(risk.quantScore)}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
              News adjustment: {formatScorePoints(risk.newsOverlay, { signed: true })}
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <div className="text-muted-foreground text-[13px]">5. Final Composite</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">
              {formatScore(risk.compositeScore)}
              <span className="text-muted-foreground ml-1 text-[14px] font-normal">/ 10</span>
            </div>
            <div className="text-muted-foreground mt-0.5 text-[13px]">Band: {risk.band.name}</div>
          </div>
        </div>

        {expanded ? (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[860px] border-collapse text-left text-[14px]">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[13px]">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Indicator / Pillar</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Value</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Warn / Danger</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Percentile (70%)</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Threshold (30%)</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Velocity</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Risk (0 to 1)</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Effective Weight</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Adds (points)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {risk.categories.map((cat) => (
                  <React.Fragment key={cat.id}>
                    <tr className="bg-muted/30 font-medium">
                      <td className="px-3.5 py-2.5" colSpan={7}>
                        <span>{cat.label}</span>
                        <span className="text-muted-foreground ml-2 text-[13px] font-normal tabular-nums">
                          (Base {cat.baseWeightPct}% to Effective{" "}
                          {formatPercent(cat.effectiveWeightPct, { decimals: 1 })} ·{" "}
                          {cat.freshCount} of {cat.totalCount} fresh)
                        </span>
                        {cat.lowConfidence ? (
                          <Badge variant="warning" className="ml-2">
                            Half weight
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {cat.score10 !== null ? `${formatScore(cat.score10)} / 10` : "N/A"}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatScorePoints(cat.weightedContributionPts, { signed: true })}
                      </td>
                    </tr>

                    {cat.indicators.map((ind) => {
                      const effIndWeightPct =
                        (cat.effectiveWeightPct / 100) * ind.normalizedWeightInCategory * 100;
                      return (
                        <tr key={ind.id} className="hover:bg-muted/20">
                          <td className="px-3.5 py-2 pl-6">
                            <div className="font-medium">{ind.label}</div>
                            <div className="text-muted-foreground text-[13px]">
                              {ind.usedSourceNote ?? ind.usedSeriesId}
                              {!ind.isAvailable ? ` · ${ind.statusReason}` : ""}
                            </div>
                          </td>
                          <td className="px-3.5 py-2 text-right tabular-nums">
                            {formatIndicatorValue(ind.value, ind.unit)}
                          </td>
                          <td className="text-muted-foreground px-3.5 py-2 text-right text-[13px] tabular-nums">
                            {ind.warning} / {ind.danger}
                          </td>
                          <td className="px-3.5 py-2 text-right tabular-nums">
                            {fmt(ind.percentileRisk, 3)}
                          </td>
                          <td className="px-3.5 py-2 text-right tabular-nums">
                            {fmt(ind.thresholdScore, 3)}
                          </td>
                          <td className="px-3.5 py-2 text-right tabular-nums">
                            {ind.velocityAddon > 0
                              ? formatNumber(ind.velocityAddon, { decimals: 3, signed: true })
                              : "0.000"}
                          </td>
                          <td className="px-3.5 py-2 text-right font-semibold tabular-nums">
                            {fmt(ind.rawRisk01, 2)}
                          </td>
                          <td className="px-3.5 py-2 text-right tabular-nums">
                            {formatPercent(effIndWeightPct, { decimals: 2 })}
                          </td>
                          <td className="px-3.5 py-2 text-right font-semibold tabular-nums">
                            {formatScorePoints(ind.contributionPts, { signed: true })}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot className="bg-muted/50 border-t font-semibold">
                <tr>
                  <td colSpan={8} className="px-3.5 py-3 text-right">
                    Sum of All Indicator Contributions (before Confluence/Relief{" "}
                    {formatScore(risk.confluenceAdj + risk.reliefAdj, { signed: true })}):
                  </td>
                  <td className="px-3.5 py-3 text-right tabular-nums">
                    {formatScorePoints(sumIndContributions, { signed: true })}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
