"use client";

import * as React from "react";
import { AlertTriangle, BookOpen, ShieldAlert, TrendingDown } from "lucide-react";
import { ReliabilityCalibrationChart } from "@/components/charts/CalibrationCharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { CoreIndicatorSpec } from "@/lib/risk/core-model";

interface MethodologyClientProps {
  mode: "DEMO" | "LIVE";
  calibration: CalibrationReport;
  coreSpecs: CoreIndicatorSpec[];
}

export function MethodologyClient({ mode, calibration, coreSpecs }: MethodologyClientProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Methodology &amp; Calibration</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Empirical calibration of the 1990+ strict expanding-window Core model ({mode} mode ·{" "}
            {calibration.totalObservations.toLocaleString("en-US")} weekly evaluations since{" "}
            {calibration.modelWindowStart}).
          </p>
        </div>
        <Badge variant="info">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Zero Look-Ahead Verified</span>
        </Badge>
      </div>

      {/* Explicit Small-Sample Caveat Banner */}
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Important Statistical Caveat:</strong> {calibration.sampleWarning}
        </p>
      </div>

      {/* Diagnostic KPI Strip */}
      <section
        aria-label="Calibration diagnostics summary"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>ROC / AUC (≥15% drop in 6m)</CardDescription>
            <CardTitle className="font-mono text-3xl tabular-nums">
              {calibration.rocAuc15in6m !== null ? calibration.rocAuc15in6m.toFixed(3) : "N/A"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Evaluated across {calibration.rocSampleCount.toLocaleString("en-US")} non-censored
            windows ({calibration.rocPositiveEpisodes} independent ≥15% target clusters).
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Typical Lead Time (Core ≥ 5.5)</CardDescription>
            <CardTitle className="font-mono text-3xl tabular-nums">
              {calibration.typicalLeadTimeDays !== null
                ? `${calibration.typicalLeadTimeDays}d`
                : "N/A"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Median calendar days between elevated Core signal crossing 5.5 and drawdown onset.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>False-Positive Rate (Core ≥ 5.5)</CardDescription>
            <CardTitle className="font-mono text-3xl tabular-nums">
              {calibration.falsePositiveRatePct !== null
                ? `${calibration.falsePositiveRatePct.toFixed(1)}%`
                : "N/A"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Share of elevated Core ≥ 5.5 readings without a ≥15% drop inside the next 6 months.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Current Core Model State</CardDescription>
            <CardTitle className="font-mono text-3xl tabular-nums">
              {calibration.currentCoreScore.toFixed(2)}
              <span className="text-muted-foreground text-sm font-normal"> / 10</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Active bucket:{" "}
            <strong className="text-foreground">{calibration.currentBucketLabel}</strong> · Logit
            news tilt: {calibration.newsTiltLogit >= 0 ? "+" : ""}
            {calibration.newsTiltLogit.toFixed(2)}.
          </CardContent>
        </Card>
      </section>

      {/* Reliability Chart */}
      <ReliabilityCalibrationChart bins={calibration.reliability15in6m} />

      {/* Empirical Bucket Matrix */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingDown className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Empirical Drawdown Matrix by Core Score Bucket (1990+)</span>
          </CardTitle>
          <CardDescription>
            Empirical frequency of peak-to-trough drops ≥10%, ≥20%, and ≥30% with 90% circular
            block-bootstrap ranges and independent episode counts
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                <tr>
                  <th className="px-3 py-2 font-medium">Core Score Bucket</th>
                  <th className="px-3 py-2 text-right font-medium">Weekly Obs</th>
                  <th className="px-3 py-2 text-right font-medium">Indep. Episodes</th>
                  <th className="px-3 py-2 text-right font-medium">P(≥10% / 3m) [90% CI]</th>
                  <th className="px-3 py-2 text-right font-medium">P(≥20% / 6m) [90% CI]</th>
                  <th className="px-3 py-2 text-right font-medium">P(≥30% / 12m) [90% CI]</th>
                  <th className="px-3 py-2 text-right font-medium">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {calibration.buckets.map((b) => {
                  const isCurrent = b.bucketId === calibration.currentBucketId;
                  return (
                    <tr
                      key={b.bucketId}
                      className={isCurrent ? "bg-sky-500/10 font-medium" : "hover:bg-muted/20"}
                    >
                      <td className="px-3 py-2">
                        <span>{b.label}</span>
                        {isCurrent ? (
                          <Badge variant="info" className="ml-2">
                            Current
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {b.sampleObs}
                        {b.pooledFromTail ? (
                          <span className="text-muted-foreground ml-1 text-[10px]">(pooled)</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {b.independentEpisodes}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {b.p10in3m.baseProbPct.toFixed(1)}%{" "}
                        <span className="text-muted-foreground text-[11px]">
                          [{b.p10in3m.baseCiLowPct.toFixed(1)}–{b.p10in3m.baseCiHighPct.toFixed(1)}
                          %]
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {b.p20in6m.baseProbPct.toFixed(1)}%{" "}
                        <span className="text-muted-foreground text-[11px]">
                          [{b.p20in6m.baseCiLowPct.toFixed(1)}–{b.p20in6m.baseCiHighPct.toFixed(1)}
                          %]
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {b.p30in12m.baseProbPct.toFixed(1)}%{" "}
                        <span className="text-muted-foreground text-[11px]">
                          [{b.p30in12m.baseCiLowPct.toFixed(1)}–
                          {b.p30in12m.baseCiHighPct.toFixed(1)}%]
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {b.lowConfidence ? (
                          <Badge variant="warning">Low (&lt;5 eps)</Badge>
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
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>11 Long-History Core Calibration Inputs (≥25 Years)</span>
          </CardTitle>
          <CardDescription>
            Every historical percentile and z-score uses strictly expanding windows up to evaluation
            date t, guaranteeing zero look-ahead leakage
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[11px] uppercase">
                <tr>
                  <th className="px-3 py-2 font-medium">Indicator</th>
                  <th className="px-3 py-2 font-medium">Direction</th>
                  <th className="px-3 py-2 text-right font-medium">Warning</th>
                  <th className="px-3 py-2 text-right font-medium">Danger</th>
                  <th className="px-3 py-2 text-right font-medium">Core Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {coreSpecs.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/20">
                    <td className="px-3 py-1.5 font-medium">{s.label}</td>
                    <td className="text-muted-foreground px-3 py-1.5">
                      {s.direction === "higher_riskier" ? "Higher = Riskier" : "Lower = Riskier"}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {s.warning} {s.unit}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {s.danger} {s.unit}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                      {(s.weight * 100).toFixed(0)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
