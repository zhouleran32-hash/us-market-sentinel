"use client";

import { ArrowRight, CheckCircle2, Play, RefreshCw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import {
  EvidenceBadge,
  QuantServiceOfflineBanner,
  QuantStatusBadge,
} from "@/components/quant/QuantBadges";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatAsOf, formatNumber } from "@/lib/format";
import type { QuantOverviewPayload } from "@/lib/quant/store";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface QuantLabOverviewClientProps {
  initialData: QuantOverviewPayload;
  timezone: DisplayTimezone;
}

export function QuantLabOverviewClient({ initialData, timezone }: QuantLabOverviewClientProps) {
  const [data, setData] = useState<QuantOverviewPayload>(initialData);
  const [runningBatch, setRunningBatch] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunAll = async () => {
    setRunningBatch(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/quant-lab", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        offline?: boolean;
        error?: string;
        overview?: QuantOverviewPayload;
        batch?: { savedCount: number; errors: Record<string, string> };
      };
      if (json.overview) {
        setData(json.overview);
      }
      if (!res.ok || json.offline) {
        setErrorMsg(json.error ?? "Python quant service is offline.");
      } else if (json.batch) {
        const errKeys = Object.keys(json.batch.errors);
        setMessage(
          errKeys.length > 0
            ? `Computed ${json.batch.savedCount} model(s). Errors on: ${errKeys.join(", ")}.`
            : `Updated all ${json.batch.savedCount} available quantitative models and cached results to SQLite.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run batch quant models.");
    } finally {
      setRunningBatch(false);
    }
  };

  const { consensus } = data;

  return (
    <div className="space-y-6">
      <PageHeaderSummary
        title="Quant Lab"
        subtitle="Experimental econometric, state-space, and econophysics models with strict no-look-ahead walk-forward testing."
        todaySummary={data.todaySummary}
        badges={
          <>
            <Badge variant="outline">Experimental Research Layer</Badge>
            <Badge variant={data.serviceOnline ? "success" : "warning"}>
              {data.serviceOnline
                ? `Quant Service Online · Python ${data.serviceHealth?.python_version ?? "3.12"}`
                : "Quant Service Offline"}
            </Badge>
            <Badge variant="outline">Mode: {data.mode}</Badge>
          </>
        }
        actions={
          <button
            type="button"
            disabled={!data.serviceOnline || runningBatch}
            onClick={handleRunAll}
            data-testid="run-all-quant-btn"
            className="bg-primary text-primary-foreground inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {runningBatch ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {runningBatch ? "Running Models..." : "Run All Available Models"}
          </button>
        }
      />

      <QuantServiceOfflineBanner online={data.serviceOnline} error={data.serviceError} />

      {message ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-[14px] text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-[14px] text-red-900 dark:text-red-200">
          {errorMsg}
        </div>
      ) : null}

      {/* Quant Consensus Strip (SPEC 2.22) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Quant Consensus Summary
          </div>
          <CardTitle className="text-[20px] leading-snug font-semibold text-balance">
            {consensus.headlineText}
          </CardTitle>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="info">
              Experimental Score (Moderate/Strong models):{" "}
              {consensus.experimentalScore10 !== null
                ? `${consensus.experimentalScore10.toFixed(1)} / 10`
                : "Unavailable (no Moderate/Strong fits)"}
            </Badge>
            <Badge variant={consensus.promotedModelIds.length > 0 ? "success" : "outline"}>
              {consensus.promotedModelIds.length > 0
                ? `Promoted (${consensus.promotionAppliedPts >= 0 ? "+" : ""}${consensus.promotionAppliedPts.toFixed(2)} pts)`
                : "Isolated from headline risk score"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3">
              <div className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                Stress
              </div>
              <div className="mt-1 text-[28px] font-semibold text-red-700 tabular-nums dark:text-red-300">
                {consensus.stressCount}
              </div>
            </div>
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3">
              <div className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                Watch
              </div>
              <div className="mt-1 text-[28px] font-semibold text-amber-800 tabular-nums dark:text-amber-200">
                {consensus.watchCount}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3">
              <div className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                Normal
              </div>
              <div className="mt-1 text-[28px] font-semibold text-emerald-800 tabular-nums dark:text-emerald-200">
                {consensus.normalCount}
              </div>
            </div>
            <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 p-3">
              <div className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                Informational
              </div>
              <div className="mt-1 text-[28px] font-semibold text-sky-800 tabular-nums dark:text-sky-200">
                {consensus.infoCount}
              </div>
            </div>
            <div className="border-border bg-muted/40 rounded-lg border p-3">
              <div className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                Strong Evidence
              </div>
              <div className="text-foreground mt-1 text-[28px] font-semibold tabular-nums">
                {consensus.strongEvidenceCount}
              </div>
            </div>
          </div>

          <div className="border-border/80 bg-muted/30 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]">
            <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              <span>{consensus.promotionNote}</span>
            </div>
            <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300">
              Next scheduled refresh: {data.nextScheduledRunHkt}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Ten Experimental Model Cards aligned to top (no badges beside titles per SPEC 2.16) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {data.cards.map((card) => {
          const run = card.cachedRun;
          const unit = run?.primary_metric_unit ?? "";
          const isTightUnit = unit === "%" || unit === "×" || unit === "σ" || unit === "α";
          const primaryDisplay =
            run && run.primary_metric_value !== null && run.primary_metric_value !== undefined
              ? `${formatNumber(run.primary_metric_value, {
                  decimals: unit === "of 3" ? 0 : Math.abs(run.primary_metric_value) >= 10 ? 1 : 2,
                })}${unit ? (isTightUnit ? unit : ` ${unit}`) : ""}`
              : "Not run yet";

          return (
            <Card key={card.modelId} className="min-w-0">
              <CardHeader className="pb-3">
                <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
                  Model {card.order} of {data.cards.length} · {card.shortTag}
                </div>
                <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold text-balance">
                  {card.name}
                </CardTitle>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {run ? (
                    <>
                      <QuantStatusBadge status={run.status} />
                      <EvidenceBadge label={run.evidence.label} />
                    </>
                  ) : (
                    <span className="border-border bg-muted inline-flex items-center rounded-md border px-2.5 py-0.5 text-[13px] font-medium text-slate-700 dark:text-slate-200">
                      {card.availableInService ? "Ready to compute" : "Awaiting quant service"}
                    </span>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="border-border/60 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 border-b pb-3">
                  <div className="min-w-0 text-[14px] text-slate-700 dark:text-slate-300">
                    {run ? run.primary_metric_label : "Primary Output"}
                  </div>
                  <div className="text-foreground text-[28px] font-semibold tabular-nums">
                    {primaryDisplay}
                  </div>
                </div>

                <p className="max-w-[70ch] text-[15px] leading-[1.5] text-pretty text-slate-800 dark:text-slate-200">
                  {run ? run.headline_summary : card.plainSummary}
                </p>

                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pt-1 text-[13px] text-slate-700 dark:text-slate-300">
                  <div className="min-w-0">
                    {run
                      ? `Data as of ${formatAsOf(run.as_of_date, timezone)} · Computed ${formatAsOf(run.computed_at_utc, timezone)}`
                      : `Scheduled nightly at ${card.nextScheduledRunHkt}`}
                  </div>
                  <Link
                    href={`/quant-lab/${card.modelId}`}
                    className="text-primary inline-flex items-center gap-1.5 font-semibold hover:underline"
                  >
                    Open Model Lab
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
