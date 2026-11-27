"use client";

import * as React from "react";
import { AlertTriangle, BookOpen, ShieldAlert, TrendingDown } from "lucide-react";
import { ReliabilityCalibrationChart } from "@/components/charts/CalibrationCharts";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatCount,
  formatIndicatorValue,
  formatNumber,
  formatPercent,
  formatScore,
} from "@/lib/format";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { CoreIndicatorSpec } from "@/lib/risk/core-model";
import type { QuantPromotionEvaluation } from "@/lib/quant/promotion";
import { summarizeMethodologyPage } from "@/lib/summary/page-summaries";

interface MethodologyClientProps {
  mode: "DEMO" | "LIVE";
  calibration: CalibrationReport;
  coreSpecs: CoreIndicatorSpec[];
  quantPromotion?: QuantPromotionEvaluation | null;
}

export function MethodologyClient({
  mode,
  calibration,
  coreSpecs,
  quantPromotion = null,
}: MethodologyClientProps) {
  const pageSummary = summarizeMethodologyPage({
    coreScore: calibration.currentCoreScore,
    rocAuc: calibration.rocAuc15in6m,
    medianLeadDays: calibration.typicalLeadTimeDays,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Methodology & Calibration"
        subtitle={`Empirical calibration of the strictly expanding-window 1990+ Core model across ${formatCount(calibration.totalObservations, "weekly evaluation")} since ${calibration.modelWindowStart}.`}
        todaySummary={pageSummary}
        badges={
          <>
            <Badge variant={mode === "DEMO" ? "warning" : "success"}>
              {mode === "DEMO" ? "Demo data" : "Live snapshot"}
            </Badge>
            <Badge variant="info" className="gap-1.5">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zero look-ahead verified</span>
            </Badge>
          </>
        }
      />

      {/* Explicit Small-Sample Caveat Banner */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:text-amber-200"
      >
        <AlertTriangle
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
          aria-hidden="true"
        />
        <p className="prose-measure leading-relaxed text-pretty">
          <strong className="text-foreground">Important statistical caveat:</strong>{" "}
          {calibration.sampleWarning}
        </p>
      </div>

      {/* Diagnostic KPI Strip */}
      <section
        aria-label="Calibration diagnostics summary"
        className="grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">ROC / AUC (≥15% drop in 6 months)</CardDescription>
            <CardTitle className="text-3xl font-bold tracking-tight tabular-nums">
              {calibration.rocAuc15in6m !== null
                ? formatNumber(calibration.rocAuc15in6m, { decimals: 3 })
                : "Unavailable"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm leading-relaxed">
            Evaluated across {formatNumber(calibration.rocSampleCount, { decimals: 0 })} weekly
            windows containing{" "}
            {formatCount(calibration.rocPositiveEpisodes, "independent target cluster")}.
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Typical lead time (Core ≥ 5.5)</CardDescription>
            <CardTitle className="text-3xl font-bold tracking-tight tabular-nums">
              {calibration.typicalLeadTimeDays !== null
                ? formatCount(calibration.typicalLeadTimeDays, "day")
                : "Unavailable"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm leading-relaxed">
            Median calendar days between an elevated Core reading crossing 5.5 and drawdown onset.
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">False-positive rate (Core ≥ 5.5)</CardDescription>
            <CardTitle className="text-3xl font-bold tracking-tight tabular-nums">
              {calibration.falsePositiveRatePct !== null
                ? formatPercent(calibration.falsePositiveRatePct, { decimals: 1 })
                : "Unavailable"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm leading-relaxed">
            Share of elevated Core ≥ 5.5 weeks not followed by a ≥15% drop within 6 months.
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-2">
            <CardDescription className="text-sm">Current Core model score</CardDescription>
            <CardTitle className="text-3xl font-bold tracking-tight tabular-nums">
              {formatScore(calibration.currentCoreScore)}{" "}
              <span className="text-muted-foreground text-base font-normal">out of 10</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-sm leading-relaxed">
            Active bucket:{" "}
            <strong className="text-foreground">{calibration.currentBucketLabel}</strong>. Logit
            news adjustment:{" "}
            <span className="tabular-nums">
              {formatScore(calibration.newsTiltLogit, { signed: true })}
            </span>
            .
          </CardContent>
        </Card>
      </section>

      {/* Reliability Chart */}
      <ReliabilityCalibrationChart bins={calibration.reliability15in6m} />

      {/* Empirical Bucket Matrix */}
      <Card className="min-w-0">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <TrendingDown
              className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <span>Empirical Drawdown Matrix by Core Score Bucket (1990+)</span>
          </CardTitle>
          <CardDescription className="prose-measure text-sm leading-relaxed">
            Observed frequency of peak-to-trough drops ≥10%, ≥20%, and ≥30% with 90% circular
            block-bootstrap ranges and independent episode counts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Core score bucket</th>
                  <th className="px-3 py-2.5 text-right font-medium">Weekly observations</th>
                  <th className="px-3 py-2.5 text-right font-medium">Independent episodes</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    ≥10% in 3 months (90% range)
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    ≥20% in 6 months (90% range)
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    ≥30% in 12 months (90% range)
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">Sample confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {calibration.buckets.map((b) => {
                  const isCurrent = b.bucketId === calibration.currentBucketId;
                  return (
                    <tr
                      key={b.bucketId}
                      className={isCurrent ? "bg-sky-500/10 font-medium" : "hover:bg-muted/20"}
                    >
                      <td className="px-3 py-2.5">
                        <span>{b.label}</span>
                        {isCurrent ? (
                          <Badge variant="info" className="ml-2">
                            Current
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatNumber(b.sampleObs, { decimals: 0 })}
                        {b.pooledFromTail ? (
                          <span className="text-muted-foreground ml-1.5 text-xs">(pooled)</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatNumber(b.independentEpisodes, { decimals: 0 })}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="font-semibold">
                          {formatPercent(b.p10in3m.baseProbPct, { decimals: 1 })}
                        </span>{" "}
                        <span className="text-muted-foreground text-xs">
                          ({formatPercent(b.p10in3m.baseCiLowPct, { decimals: 1 })} to{" "}
                          {formatPercent(b.p10in3m.baseCiHighPct, { decimals: 1 })})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="font-semibold">
                          {formatPercent(b.p20in6m.baseProbPct, { decimals: 1 })}
                        </span>{" "}
                        <span className="text-muted-foreground text-xs">
                          ({formatPercent(b.p20in6m.baseCiLowPct, { decimals: 1 })} to{" "}
                          {formatPercent(b.p20in6m.baseCiHighPct, { decimals: 1 })})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="font-semibold">
                          {formatPercent(b.p30in12m.baseProbPct, { decimals: 1 })}
                        </span>{" "}
                        <span className="text-muted-foreground text-xs">
                          ({formatPercent(b.p30in12m.baseCiLowPct, { decimals: 1 })} to{" "}
                          {formatPercent(b.p30in12m.baseCiHighPct, { decimals: 1 })})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {b.lowConfidence ? (
                          <Badge variant="warning">Low (&lt;5 episodes)</Badge>
                        ) : (
                          <Badge variant="success">Standard</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Core Feature Specification Table */}
      <DetailsToggle label="11 long-history Core calibration inputs (≥25 years)">
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert
                className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
                aria-hidden="true"
              />
              <span>11 Long-History Core Calibration Inputs (≥25 Years)</span>
            </CardTitle>
            <CardDescription className="prose-measure text-sm leading-relaxed">
              Every historical percentile uses strictly expanding windows up to evaluation date t so
              future outcomes never leak backward.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Indicator</th>
                    <th className="px-3 py-2.5 font-medium">Risk direction</th>
                    <th className="px-3 py-2.5 text-right font-medium">Warning threshold</th>
                    <th className="px-3 py-2.5 text-right font-medium">Danger threshold</th>
                    <th className="px-3 py-2.5 text-right font-medium">Core weight</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {coreSpecs.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-medium">{s.label}</td>
                      <td className="text-muted-foreground px-3 py-2">
                        {s.direction === "higher_riskier"
                          ? "Higher reading increases risk"
                          : "Lower reading increases risk"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatIndicatorValue(s.warning, s.unit)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatIndicatorValue(s.danger, s.unit)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatPercent(s.weight * 100, { decimals: 0 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </DetailsToggle>

      {/* SPEC 2.22: Experimental Quant Signal Promotion Test Scorecard */}
      {quantPromotion ? (
        <Card className="min-w-0" data-testid="methodology-quant-promotion-card">
          <CardHeader className="pb-3">
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              <TrendingDown className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Experimental Quant Lab Promotion Test Scorecard</span>
              <Badge variant={quantPromotion.allowValidatedQuantSignals ? "success" : "outline"}>
                {quantPromotion.allowValidatedQuantSignals
                  ? "Switch ON in Settings"
                  : "Switch OFF (Isolated)"}
              </Badge>
            </CardTitle>
            <CardDescription className="prose-measure text-sm leading-relaxed">
              A Quant Lab model may influence the composite risk score (capped at ±0.50 points) only
              if: (a) walk-forward 3-month AUC lower confidence bound exceeds 0.55, (b) blending it
              improves 3-month out-of-sample Brier score by at least 0.01 over Core alone, (c)
              positive stability holds in two eras, and (d) you turn on &ldquo;Allow validated quant
              signals&rdquo; in Settings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead className="bg-muted/60 text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Quant Model</th>
                    <th className="px-3 py-2.5 font-medium">Evidence</th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      AUC Lower Bound (&gt; 0.55)
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">Brier Gain (&ge; +0.010)</th>
                    <th className="px-3 py-2.5 text-center font-medium">Two-Era Stability</th>
                    <th className="px-3 py-2.5 text-right font-medium">Promotion Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {quantPromotion.checks.map((c) => (
                    <tr key={c.modelId} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-medium">{c.name}</td>
                      <td className="px-3 py-2">
                        <Badge variant="outline">{c.evidenceLabel}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {c.aucCiLow3m !== null ? c.aucCiLow3m.toFixed(3) : "Unavailable"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {c.brierImprovement3m !== null
                          ? `${c.brierImprovement3m >= 0 ? "+" : ""}${c.brierImprovement3m.toFixed(3)}`
                          : "Unavailable"}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {c.informationalOnly
                          ? "Informational"
                          : c.stabilityPassed
                            ? "Passed"
                            : "Not passed"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Badge variant={c.eligible ? "success" : "outline"}>
                          {c.eligible ? "Eligible" : "Blocked"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
