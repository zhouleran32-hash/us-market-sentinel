"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsToggle, InfoTooltip } from "@/components/ui/DetailModeContext";
import { formatAsOf, formatPercent, formatRatio } from "@/lib/format";
import type { EarlyWarningStatus, NearTermScenarioReport } from "@/lib/scenarios/types";

const TONE_SEGMENT_CLASS: Record<string, string> = {
  emerald: "bg-emerald-500 text-slate-950",
  sky: "bg-sky-500 text-slate-950",
  amber: "bg-amber-400 text-slate-950",
  orange: "bg-orange-500 text-white",
  rose: "bg-rose-600 text-white",
};

const TONE_DOT_CLASS: Record<string, string> = {
  emerald: "bg-emerald-600 dark:bg-emerald-400",
  sky: "bg-sky-600 dark:bg-sky-400",
  amber: "bg-amber-600 dark:bg-amber-400",
  orange: "bg-orange-600 dark:bg-orange-400",
  rose: "bg-rose-600 dark:bg-rose-400",
};

const TONE_METER_CLASS: Record<EarlyWarningStatus, string> = {
  confirmed: "bg-red-600 dark:bg-red-400",
  partly_seen: "bg-amber-600 dark:bg-amber-400",
  not_seen: "bg-emerald-600 dark:bg-emerald-400",
};

function StatusChip({ status }: { status: EarlyWarningStatus }) {
  if (status === "confirmed") {
    return (
      <Badge variant="danger">
        <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Confirmed</span>
      </Badge>
    );
  }
  if (status === "partly_seen") {
    return (
      <Badge variant="warning">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Partly seen</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Not seen</span>
    </Badge>
  );
}

export function NearTermStrip({
  nearTerm,
  compact = false,
}: {
  nearTerm: NearTermScenarioReport;
  compact?: boolean;
}) {
  const keySignals = nearTerm.scenarios
    .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
    .flatMap((s) =>
      s.signals.slice(0, 1).map((sig) => ({
        ...sig,
        scenarioCode: s.code,
        scenarioName: s.shortLabel,
        scenarioTone: s.tone,
      }))
    );

  const elevatedSignals = nearTerm.scenarios
    .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
    .flatMap((s) =>
      s.signals
        .filter((sig) => sig.status !== "not_seen")
        .map((sig) => ({
          ...sig,
          scenarioCode: s.code,
          scenarioName: s.shortLabel,
          scenarioTone: s.tone,
        }))
    );

  const displayedSignals =
    elevatedSignals.length >= 3 ? elevatedSignals.slice(0, 4) : keySignals.slice(0, 3);

  const sumPct = nearTerm.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);
  const scenarioD = nearTerm.scenarios.find((s) => s.id === "D");
  const scenarioE = nearTerm.scenarios.find((s) => s.id === "E");
  const severeSumPct = (scenarioD?.probabilityPct ?? 0) + (scenarioE?.probabilityPct ?? 0);

  return (
    <Card data-testid="near-term-scenario-strip">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Near-Term Scenario Strip (Next 1–3 Months)</span>
              <InfoTooltip
                ariaLabel="Explain scenario sum"
                text={`All five mutually exclusive market paths (A through E) sum to ${formatPercent(sumPct, { decimals: 1 })}.`}
              />
            </CardTitle>

            {/* SPEC 2.16 #2: Two plain lines + "How is this calculated?" + one cumulative odds row */}
            <div className="text-muted-foreground max-w-[70ch] space-y-1 text-[15px] leading-[1.5]">
              <p>
                Blends 60% long-term historical Core probabilities with 40% similar historical
                market episodes.{" "}
                <Link
                  href="/methodology#near-term"
                  className="text-foreground font-medium underline underline-offset-4 hover:opacity-80"
                >
                  How is this calculated?
                </Link>
              </p>
              <p className="text-foreground font-medium tabular-nums">
                Drop of 10% or more:{" "}
                {formatPercent(nearTerm.thresholds.reconciledSumCDE, { decimals: 1 })} · 20% or
                more: {formatPercent(nearTerm.thresholds.reconciledSumDE, { decimals: 1 })} · 30% or
                more: {formatPercent(nearTerm.thresholds.reconciledE, { decimals: 1 })}
              </p>
            </div>
          </div>

          {compact ? (
            <Link
              href="/scenarios"
              className="text-primary inline-flex shrink-0 items-center gap-1 text-[14px] font-medium underline-offset-4 hover:underline"
            >
              <span>Open Scenario &amp; Stress Lab</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Stacked horizontal probability bar: label only segments >= 6% */}
        <div
          role="img"
          aria-label={`Near-term 1 to 3 month scenario distribution summing to ${formatPercent(sumPct, { decimals: 1 })}`}
          className="bg-muted flex h-10 w-full overflow-hidden rounded-xl border"
        >
          {nearTerm.scenarios.map((sc) => {
            if (sc.probabilityPct <= 0) return null;
            const showInlineText = sc.probabilityPct >= 6;
            return (
              <div
                key={sc.id}
                style={{ width: `${sc.probabilityPct}%` }}
                title={`${sc.code}. ${sc.name}: ${formatPercent(sc.probabilityPct, { decimals: 1 })}`}
                className={`flex items-center justify-center px-1.5 text-[13px] font-semibold tabular-nums transition-all ${TONE_SEGMENT_CLASS[sc.tone] ?? "bg-muted"}`}
              >
                {showInlineText ? (
                  <span className="truncate">
                    {sc.code} · {formatPercent(sc.probabilityPct, { decimals: 1 })}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* 4 clean non-truncating cards: A, B, C, and grouped D+E "Severe" with tooltip */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {nearTerm.scenarios
            .filter((sc) => sc.id === "A" || sc.id === "B" || sc.id === "C")
            .map((sc) => (
              <div
                key={sc.id}
                className="bg-muted/35 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3.5 py-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT_CLASS[sc.tone] ?? "bg-slate-500"}`}
                  />
                  <div className="min-w-0">
                    <div className="text-[14px] leading-snug font-semibold">
                      {sc.code}. {sc.shortLabel}
                    </div>
                    <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
                      S&amp;P {formatPercent(sc.spxReturnRangePct[0], { decimals: 0 })} to{" "}
                      {formatPercent(sc.spxReturnRangePct[1], { decimals: 0 })}
                    </div>
                  </div>
                </div>
                <span className="text-[18px] font-bold tabular-nums">
                  {formatPercent(sc.probabilityPct, { decimals: 1 })}
                </span>
              </div>
            ))}

          <div
            title={`Bear leg (20 to 30% drop): ${formatPercent(scenarioD?.probabilityPct ?? 0, { decimals: 1 })} · Crash (30% or more): ${formatPercent(scenarioE?.probabilityPct ?? 0, { decimals: 1 })}`}
            className="bg-muted/35 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3.5 py-3"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600 dark:bg-rose-400"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-[14px] leading-snug font-semibold">
                  <span>Severe (D + E)</span>
                  <InfoTooltip
                    ariaLabel="Show Bear leg and Crash breakdown"
                    text={`Bear leg (20% to 30% drop): ${formatPercent(scenarioD?.probabilityPct ?? 0, { decimals: 1 })}. Systemic crash (30% or more): ${formatPercent(scenarioE?.probabilityPct ?? 0, { decimals: 1 })}.`}
                  />
                </div>
                <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
                  Drop of 20% or more
                </div>
              </div>
            </div>
            <span className="text-[18px] font-bold tabular-nums">
              {formatPercent(severeSumPct, { decimals: 1 })}
            </span>
          </div>
        </div>

        {/* SPEC 2.16 #3: Live Early-Warning Lights */}
        <div className="bg-muted/25 space-y-3 rounded-xl border p-4">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <Eye className="text-muted-foreground h-4 w-4" aria-hidden="true" />
            <span>Live Early-Warning Lights</span>
          </div>

          <div className="grid items-start gap-4 md:grid-cols-3">
            {displayedSignals.map((sig) => (
              <div
                key={`${sig.scenarioCode}-${sig.id}`}
                className="bg-card flex flex-col gap-3 rounded-xl border p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT_CLASS[sig.scenarioTone] ?? "bg-slate-500"}`}
                  />
                  <Badge variant="outline">Scenario {sig.scenarioCode}</Badge>
                  <StatusChip status={sig.status} />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[15px] leading-snug font-semibold">{sig.label}</div>
                  <div className="text-[14px] font-medium tabular-nums">
                    Now {sig.currentValueLabel}
                    {sig.triggerShort ? (
                      <span className="text-muted-foreground font-normal">
                        {" "}
                        · {sig.triggerShort}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div
                  className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
                  role="progressbar"
                  aria-label={`${sig.label} warning meter`}
                  aria-valuenow={sig.progressPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-full rounded-full transition-all ${TONE_METER_CLASS[sig.status]}`}
                    style={{ width: `${Math.max(4, Math.min(100, sig.progressPct ?? 0))}%` }}
                  />
                </div>

                <p className="text-muted-foreground text-[14px] leading-[1.45]">
                  {sig.plainMeaning ?? sig.thresholdLabel}
                </p>
              </div>
            ))}
          </div>

          <DetailsToggle label="Data footnote">
            <p className="text-muted-foreground text-[13px] tabular-nums">
              Data as of {formatAsOf(nearTerm.asOfDate)} · QQQ ranges scale with downside
              sensitivity {formatRatio(nearTerm.qqqDownsideBeta)}{" "}
              {nearTerm.qqqBetaUsedFallback ? "(fallback)" : "(3-year empirical vs S&P 500)"}.
            </p>
          </DetailsToggle>
        </div>
      </CardContent>
    </Card>
  );
}
