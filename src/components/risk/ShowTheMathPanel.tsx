"use client";

import * as React from "react";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CompositeRiskResult } from "@/lib/risk/scoring";

function fmt(val: number | null, decimals = 2): string {
  if (val === null) return "N/A";
  return val.toFixed(decimals);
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
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>Show the Math (Reproducible Audit)</span>
            </CardTitle>
            <CardDescription className="mt-1">
              Every composite digit checks out by hand from indicator normalization:{" "}
              <code className="bg-muted rounded px-1 py-0.5 text-[11px]">
                min(1, 0.7×percentile + 0.3×threshold + velocityAddon)
              </code>
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="hover:bg-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
            aria-expanded={expanded}
          >
            <span>{expanded ? "Hide Full Table" : "Expand Full Math"}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Hand-checkable Step-by-Step Summary Equation */}
        <div className="bg-muted/40 grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <div className="text-muted-foreground text-[11px]">1. Weighted Pillars Sum</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
              {sumCatContributions.toFixed(3)}
            </div>
            <div className="text-muted-foreground text-[11px]">
              Sum of {risk.indicators.filter((i) => i.isAvailable).length} indicators:{" "}
              {sumIndContributions.toFixed(3)}
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[11px]">2. Confluence Rule</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
              {risk.confluenceAdj >= 0 ? "+" : ""}
              {risk.confluenceAdj.toFixed(2)}
            </div>
            <div className="text-muted-foreground text-[11px]">
              {risk.highCategoriesCount} pillars ≥ 7.0 (needs 4 for +0.5, 6 for +1.0)
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[11px]">3. Relief Rule</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
              {risk.reliefAdj.toFixed(2)}
            </div>
            <div className="text-muted-foreground text-[11px]">
              {risk.lowCategoriesCount} pillars ≤ 4.0 (needs 6 for -0.5)
            </div>
          </div>

          <div>
            <div className="text-muted-foreground text-[11px]">4. Quant Score (Clamped)</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
              {risk.quantScore.toFixed(2)}
            </div>
            <div className="text-muted-foreground text-[11px]">
              News overlay: {risk.newsOverlay >= 0 ? "+" : ""}
              {risk.newsOverlay.toFixed(2)}
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <div className="text-muted-foreground text-[11px]">5. Final Composite</div>
            <div className="mt-0.5 font-mono text-2xl font-bold tabular-nums">
              {risk.compositeScore.toFixed(2)}
              <span className="text-muted-foreground text-xs font-normal"> / 10</span>
            </div>
            <div className="text-muted-foreground text-[11px]">Band: {risk.band.name}</div>
          </div>
        </div>

        {expanded ? (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Indicator / Pillar</th>
                  <th className="px-3 py-2.5 text-right font-medium">Level</th>
                  <th className="px-3 py-2.5 text-right font-medium">Warn / Danger</th>
                  <th className="px-3 py-2.5 text-right font-medium">Pct (0.7)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Thresh (0.3)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Vel Add</th>
                  <th className="px-3 py-2.5 text-right font-medium">Risk (0–1)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Eff. Wt</th>
                  <th className="px-3 py-2.5 text-right font-medium">Contrib (pts)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {risk.categories.map((cat) => (
                  <React.Fragment key={cat.id}>
                    <tr className="bg-muted/30 font-medium">
                      <td className="px-3 py-2" colSpan={7}>
                        <span>{cat.label}</span>
                        <span className="text-muted-foreground ml-2 text-[11px] font-normal">
                          (Base {cat.baseWeightPct}% → Eff {cat.effectiveWeightPct.toFixed(1)}% ·
                          Fresh {cat.freshCount}/{cat.totalCount})
                        </span>
                        {cat.lowConfidence ? (
                          <Badge variant="warning" className="ml-2">
                            Low Confidence ½ Wt
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {cat.score10 !== null ? `${cat.score10.toFixed(2)} / 10` : "N/A"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        +{cat.weightedContributionPts.toFixed(3)}
                      </td>
                    </tr>

                    {cat.indicators.map((ind) => {
                      const effIndWeightPct =
                        (cat.effectiveWeightPct / 100) * ind.normalizedWeightInCategory * 100;
                      return (
                        <tr key={ind.id} className="hover:bg-muted/20">
                          <td className="px-3 py-1.5 pl-6">
                            <div className="font-medium">{ind.label}</div>
                            <div className="text-muted-foreground text-[10px]">
                              {ind.usedSourceNote ?? ind.usedSeriesId}
                              {!ind.isAvailable ? ` • ${ind.statusReason}` : ""}
                            </div>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {ind.value !== null ? `${fmt(ind.value)} ${ind.unit}` : "N/A"}
                          </td>
                          <td className="text-muted-foreground px-3 py-1.5 text-right font-mono text-[11px] tabular-nums">
                            {ind.warning} / {ind.danger}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmt(ind.percentileRisk, 3)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {fmt(ind.thresholdScore, 3)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {ind.velocityAddon > 0 ? `+${ind.velocityAddon.toFixed(3)}` : "0.000"}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                            {fmt(ind.rawRisk01, 3)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {effIndWeightPct.toFixed(2)}%
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                            +{ind.contributionPts.toFixed(4)}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot className="bg-muted/50 border-t font-semibold">
                <tr>
                  <td colSpan={8} className="px-3 py-2.5 text-right">
                    Sum of All Indicator Contributions (before Confluence/Relief{" "}
                    {risk.confluenceAdj + risk.reliefAdj >= 0 ? "+" : ""}
                    {(risk.confluenceAdj + risk.reliefAdj).toFixed(2)}):
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    +{sumIndContributions.toFixed(3)}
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
