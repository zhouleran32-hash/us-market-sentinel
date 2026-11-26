"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Fingerprint,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import type { AuditStatus, DataAuditReport } from "@/lib/audit/cross-checks";
import { formatAsOf, formatNumber, formatPercent, formatRatio } from "@/lib/format";
import type { ModelSanityReport } from "@/lib/risk/sanity";
import { summarizeAuditPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

function AuditStatusBadge({ status }: { status: AuditStatus }) {
  if (status === "ok") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>OK</span>
      </Badge>
    );
  }
  if (status === "warn") {
    return (
      <Badge variant="warning">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Warn</span>
      </Badge>
    );
  }
  return (
    <Badge variant="danger">
      <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Fail</span>
    </Badge>
  );
}

export function AuditClient({
  initialAudit,
  initialSanity,
  reproducibility,
  timezone,
}: {
  initialAudit: DataAuditReport;
  initialSanity: ModelSanityReport;
  reproducibility: {
    asOfDate: string;
    dataSnapshotHash: string;
    codeVersion: string;
  };
  timezone: DisplayTimezone;
}) {
  const [audit, setAudit] = React.useState<DataAuditReport>(initialAudit);
  const [sanity, setSanity] = React.useState<ModelSanityReport>(initialSanity);
  const [repro, setRepro] = React.useState(reproducibility);
  const [running, setRunning] = React.useState(false);

  async function handleRunAuditNow() {
    setRunning(true);
    try {
      const res = await fetch("/api/audit", { method: "POST" });
      if (res.ok) {
        const json = (await res.json()) as {
          audit: DataAuditReport;
          sanity: ModelSanityReport;
          reproducibility: typeof reproducibility;
        };
        setAudit(json.audit);
        if (json.sanity) setSanity(json.sanity);
        if (json.reproducibility) setRepro(json.reproducibility);
      }
    } finally {
      setRunning(false);
    }
  }

  const summarySentence = summarizeAuditPage({
    okCount: audit.summaryCounts.ok,
    warnCount: audit.summaryCounts.warn,
    failCount: audit.summaryCounts.fail,
    capeAgeMonths: audit.capeAudit.ageMonths,
  });

  const horizons = [
    audit.capeAudit.lag1Backtest,
    audit.capeAudit.lag3Backtest,
    audit.capeAudit.lag12Backtest,
  ];

  return (
    <div className="space-y-6">
      <PageHeaderSummary
        title="Data Audit & Trust Checks"
        subtitle="Independent source comparisons, Shiller CAPE nowcast error backtest, trailing vs forward valuation audit, and snapshot reproducibility."
        badges={
          <>
            <Badge
              variant={
                audit.summaryCounts.fail > 0
                  ? "danger"
                  : audit.summaryCounts.warn > 0
                    ? "warning"
                    : "success"
              }
            >
              {audit.summaryCounts.ok} matched · {audit.summaryCounts.warn}{" "}
              {audit.summaryCounts.warn === 1 ? "warning" : "warnings"} · {audit.summaryCounts.fail}{" "}
              failed
            </Badge>
            <Badge variant="outline">Last checked {formatAsOf(audit.checkedAtUtc, timezone)}</Badge>
          </>
        }
        actions={
          <Button type="button" onClick={() => void handleRunAuditNow()} disabled={running}>
            <RefreshCw className={`h-4 w-4 ${running ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{running ? "Running Audit..." : "Run Cross-Checks Now"}</span>
          </Button>
        }
        todaySummary={summarySentence}
      />

      {/* 1. Independent Source Cross-Checks */}
      <Card data-testid="cross-checks-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Independent Source Cross-Checks</span>
          </CardTitle>
          <CardDescription>
            Every critical series is verified against a second independent provider or recomputed
            directly from raw closing prices.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            {audit.crossChecks.map((check) => (
              <div
                key={check.id}
                className="bg-muted/30 grid gap-3 rounded-xl border p-4 md:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[16px] font-semibold">{check.label}</span>
                    <AuditStatusBadge status={check.status} />
                  </div>
                  <p className="text-muted-foreground max-w-[70ch] text-[15px] leading-[1.5]">
                    {check.explanation}
                  </p>
                  <div className="grid gap-2 pt-1 text-[14px] sm:grid-cols-2">
                    <div className="bg-card rounded-lg border px-3 py-2 tabular-nums">
                      <div className="text-muted-foreground text-[12px]">{check.primarySource}</div>
                      <div className="font-semibold">
                        {check.primaryValue}
                        {check.primaryDate ? (
                          <span className="text-muted-foreground ml-2 text-[13px] font-normal">
                            ({formatAsOf(check.primaryDate, timezone)})
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="bg-card rounded-lg border px-3 py-2 tabular-nums">
                      <div className="text-muted-foreground text-[12px]">
                        {check.secondarySource}
                      </div>
                      <div className="font-semibold">
                        {check.secondaryValue}
                        {check.secondaryDate ? (
                          <span className="text-muted-foreground ml-2 text-[13px] font-normal">
                            ({formatAsOf(check.secondaryDate, timezone)})
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-between text-left tabular-nums md:min-w-[180px] md:text-right">
                  <div>
                    <div className="text-muted-foreground text-[12px]">Measured Difference</div>
                    <div className="text-[16px] font-semibold">{check.differenceLabel}</div>
                  </div>
                  <div className="text-muted-foreground mt-2 text-[12px]">
                    Tolerance: {check.toleranceLabel}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 2. Shiller CAPE Nowcast Verification & Historical Backtest */}
      <Card data-testid="cape-backtest-card">
        <CardHeader>
          <CardTitle>Shiller CAPE Nowcast Audit &amp; Backtest</CardTitle>
          <CardDescription>
            Compares today’s scaled CAPE against the official Shiller spreadsheet baseline and tests
            the scaling formula across historical months since 1881.
          </CardDescription>
          <div className="pt-1">
            <AuditStatusBadge status={audit.capeAudit.status} />
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
              <div className="text-muted-foreground text-[13px]">Daily Nowcast CAPE</div>
              <div className="mt-1 text-2xl font-bold">
                {formatRatio(audit.capeAudit.storedNowcastCape)}
              </div>
              <div className="text-muted-foreground mt-1 text-[13px]">
                Formula value: {formatRatio(audit.capeAudit.handComputedNowcastCape)}
              </div>
            </div>

            <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
              <div className="text-muted-foreground text-[13px]">Latest Official Shiller CAPE</div>
              <div className="mt-1 text-2xl font-bold">
                {formatRatio(audit.capeAudit.officialCape)}
              </div>
              <div className="text-muted-foreground mt-1 text-[13px]">
                Official month: {audit.capeAudit.officialMonth ?? "N/A"}
              </div>
            </div>

            <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
              <div className="text-muted-foreground text-[13px]">Official Baseline Age</div>
              <div className="mt-1 text-2xl font-bold">
                {audit.capeAudit.ageMonths} {audit.capeAudit.ageMonths === 1 ? "month" : "months"}
              </div>
              <div className="text-muted-foreground mt-1 text-[13px]">
                Longer gaps create earnings-lag drift
              </div>
            </div>

            <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
              <div className="text-muted-foreground text-[13px]">1-Month Historical Error</div>
              <div className="mt-1 text-2xl font-bold">
                {formatNumber(audit.capeAudit.lag1Backtest.maeX, { decimals: 2 })}×
              </div>
              <div className="text-muted-foreground mt-1 text-[13px]">
                Mean absolute error (
                {audit.capeAudit.lag1Backtest.sampleCount.toLocaleString("en-US")} months)
              </div>
            </div>
          </div>

          <p className="text-muted-foreground max-w-[70ch] text-[15px] leading-[1.5]">
            {audit.capeAudit.statusReason}
          </p>

          <DetailsToggle label="Historical backtest distribution (1M, 3M, and 12M lags)">
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-left text-[14px] tabular-nums">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Lag Tested</th>
                    <th className="px-4 py-2.5 font-semibold">Months Tested</th>
                    <th className="px-4 py-2.5 font-semibold">Mean Bias</th>
                    <th className="px-4 py-2.5 font-semibold">Median Abs. Error</th>
                    <th className="px-4 py-2.5 font-semibold">Mean Abs. Error</th>
                    <th className="px-4 py-2.5 font-semibold">95th Pct Error</th>
                    <th className="px-4 py-2.5 font-semibold">Range (Under / Over)</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {horizons.map((h) => (
                    <tr key={h.lagMonths}>
                      <td className="px-4 py-2.5 font-medium">
                        {h.lagMonths} {h.lagMonths === 1 ? "month" : "months"}
                      </td>
                      <td className="px-4 py-2.5">
                        {h.sampleCount.toLocaleString("en-US")} ({h.startMonth} to {h.endMonth})
                      </td>
                      <td className="px-4 py-2.5">
                        {formatNumber(h.meanSignedErrorX, { decimals: 3, signed: true })}×
                      </td>
                      <td className="px-4 py-2.5">{h.medianAbsErrorX.toFixed(3)}×</td>
                      <td className="px-4 py-2.5 font-semibold">
                        {h.maeX.toFixed(3)}× ({h.meanAbsPctError.toFixed(2)}%)
                      </td>
                      <td className="px-4 py-2.5">
                        {h.p95AbsErrorX.toFixed(2)}× ({h.p95AbsPctError.toFixed(1)}%)
                      </td>
                      <td className="px-4 py-2.5">
                        {formatNumber(h.maxUnderestimateX, { decimals: 2 })}× to{" "}
                        {formatNumber(h.maxOverestimateX, { decimals: 2, signed: true })}×
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DetailsToggle>
        </CardContent>
      </Card>

      {/* 3. Proxy P/E & Dual Equity Risk Premium + Reproducibility + Sanity */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Proxy P/E &amp; Dual Equity Risk Premium</CardTitle>
            <CardDescription>
              Trailing earnings yield typically looks lower than forward consensus estimates; both
              calculations are shown side by side for honesty.
            </CardDescription>
            <div className="pt-1">
              <Badge variant={audit.erpAudit.forwardPeValue === null ? "warning" : "success"}>
                {audit.erpAudit.forwardPeValue === null
                  ? "Proxy: trailing P/E"
                  : "Manual Forward P/E Active"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
                <div className="text-muted-foreground text-[13px]">
                  Using Trailing SPY Proxy ({formatRatio(audit.erpAudit.trailingPeValue)})
                </div>
                <div className="mt-1 text-2xl font-bold">
                  {formatPercent(audit.erpAudit.trailingErpPct, { decimals: 2 })}
                </div>
                <div className="text-muted-foreground mt-1 text-[13px]">
                  Earnings yield minus{" "}
                  {formatPercent(audit.erpAudit.tenYearYieldPct, { decimals: 2 })} 10-year Treasury
                </div>
              </div>

              <div className="bg-muted/35 rounded-xl border p-4 tabular-nums">
                <div className="text-muted-foreground text-[13px]">
                  Using Manual Forward P/E (
                  {audit.erpAudit.forwardPeValue
                    ? formatRatio(audit.erpAudit.forwardPeValue)
                    : "Not entered"}
                  )
                </div>
                <div className="mt-1 text-2xl font-bold">
                  {audit.erpAudit.forwardErpPct !== null
                    ? formatPercent(audit.erpAudit.forwardErpPct, { decimals: 2 })
                    : "Not entered"}
                </div>
                <div className="text-muted-foreground mt-1 text-[13px]">
                  {audit.erpAudit.forwardPeAsOf
                    ? `Entered for ${formatAsOf(audit.erpAudit.forwardPeAsOf, timezone)}`
                    : "Update on Indicators or Settings"}
                </div>
              </div>
            </div>

            {audit.erpAudit.needsMonthlyReminder ? (
              <div className="rounded-xl border border-amber-600/35 bg-amber-500/10 p-3.5 text-[14px] text-amber-900 dark:text-amber-200">
                <p className="leading-[1.5]">
                  <span className="font-semibold">Monthly reminder:</span>{" "}
                  {audit.erpAudit.reminderReason}{" "}
                  <Link href="/indicators" className="font-semibold underline underline-offset-4">
                    Enter Forward P/E on Indicators
                  </Link>
                  .
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck
                className="h-5 w-5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>Sanity Rules &amp; Snapshot Reproducibility</span>
            </CardTitle>
            <CardDescription>
              Mathematical consistency checks run after every recalculation alongside deterministic
              data hashes.
            </CardDescription>
            <div className="pt-1">
              <Badge variant={sanity.passedAll ? "success" : "danger"}>
                {sanity.passedAll
                  ? `All ${sanity.checks.length} sanity rules passed`
                  : `${sanity.failedCount} sanity rule failure(s)`}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {sanity.checks.map((item) => (
                <div
                  key={item.id}
                  className="bg-muted/30 flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-[14px]"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{item.label}</div>
                    <div className="text-muted-foreground mt-0.5 text-[13px]">{item.detail}</div>
                  </div>
                  <Badge variant={item.passed ? "success" : "danger"}>
                    {item.passed ? "Pass" : "Fail"}
                  </Badge>
                </div>
              ))}
            </div>

            <div className="bg-muted/35 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-[14px]">
              <div className="flex items-center gap-2">
                <Fingerprint className="text-muted-foreground h-4 w-4" aria-hidden="true" />
                <span>Latest Snapshot ({formatAsOf(repro.asOfDate, timezone)})</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Data hash:</span>
                <code className="bg-card rounded border px-2 py-0.5 font-mono text-[13px]">
                  {repro.dataSnapshotHash}
                </code>
                <span className="text-muted-foreground">Version:</span>
                <code className="bg-card rounded border px-2 py-0.5 font-mono text-[13px]">
                  {repro.codeVersion}
                </code>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
