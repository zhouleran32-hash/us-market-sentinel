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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { EarlyWarningStatus, NearTermScenarioReport } from "@/lib/scenarios/types";

const TONE_SEGMENT_CLASS: Record<string, string> = {
  emerald: "bg-emerald-500 text-slate-950",
  sky: "bg-sky-500 text-slate-950",
  amber: "bg-amber-400 text-slate-950",
  orange: "bg-orange-500 text-white",
  rose: "bg-rose-600 text-white",
};

const TONE_DOT_CLASS: Record<string, string> = {
  emerald: "bg-emerald-500",
  sky: "bg-sky-500",
  amber: "bg-amber-400",
  orange: "bg-orange-500",
  rose: "bg-rose-600",
};

function StatusChip({ status }: { status: EarlyWarningStatus }) {
  if (status === "confirmed") {
    return (
      <Badge variant="danger" className="gap-1 px-1.5 py-0 text-[10px]">
        <AlertOctagon className="h-3 w-3" aria-hidden="true" />
        <span>Confirmed</span>
      </Badge>
    );
  }
  if (status === "partly_seen") {
    return (
      <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>Partly seen</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1 px-1.5 py-0 text-[10px]">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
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
  // Highlight downside warning lights (C, D, E) plus overall top active warning
  const keySignals = nearTerm.scenarios
    .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
    .flatMap((s) =>
      s.signals.slice(0, 1).map((sig) => ({
        ...sig,
        scenarioCode: s.code,
        scenarioName: s.shortLabel,
      }))
    );

  // Also grab secondary key signals if any C/D/E signals are confirmed or partly seen
  const elevatedSignals = nearTerm.scenarios
    .filter((s) => s.id === "C" || s.id === "D" || s.id === "E")
    .flatMap((s) =>
      s.signals
        .filter((sig) => sig.status !== "not_seen")
        .map((sig) => ({
          ...sig,
          scenarioCode: s.code,
          scenarioName: s.shortLabel,
        }))
    );

  const displayedSignals =
    elevatedSignals.length >= 3 ? elevatedSignals.slice(0, 4) : keySignals.slice(0, 3);

  const sumPct = nearTerm.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);

  return (
    <Card data-testid="near-term-scenario-strip">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="text-primary h-4 w-4" aria-hidden="true" />
              <CardTitle className="text-base">
                Near-Term Scenario Strip (Next 1–3 Months)
              </CardTitle>
              <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                Sum {sumPct.toFixed(1)}%
              </Badge>
            </div>
            <CardDescription className="mt-1">
              Exclusive 60/40 blend (Expanding Core + Separated Analogs). Reconciled: C+D+E ={" "}
              <span className="text-foreground font-mono font-medium tabular-nums">
                {nearTerm.thresholds.reconciledSumCDE.toFixed(1)}%
              </span>{" "}
              (&ge;10% drop), D+E ={" "}
              <span className="text-foreground font-mono font-medium tabular-nums">
                {nearTerm.thresholds.reconciledSumDE.toFixed(1)}%
              </span>{" "}
              (&ge;20% drop), E ={" "}
              <span className="text-foreground font-mono font-medium tabular-nums">
                {nearTerm.thresholds.reconciledE.toFixed(1)}%
              </span>{" "}
              (&ge;30% crash).
            </CardDescription>
          </div>

          {compact ? (
            <Link
              href="/scenarios"
              className="text-primary inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
            >
              <span>Open Scenario &amp; Stress Lab</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Stacked horizontal probability bar */}
        <div
          role="img"
          aria-label={`Near-term 1 to 3 month scenario distribution summing to ${sumPct.toFixed(1)}%`}
          className="bg-muted flex h-9 w-full overflow-hidden rounded-lg border"
        >
          {nearTerm.scenarios.map((sc) => {
            if (sc.probabilityPct <= 0) return null;
            const showInlineText = sc.probabilityPct >= 7;
            return (
              <div
                key={sc.id}
                style={{ width: `${sc.probabilityPct}%` }}
                title={`${sc.code}. ${sc.name}: ${sc.probabilityPct.toFixed(1)}%`}
                className={`flex items-center justify-center px-1 text-xs font-semibold tabular-nums transition-all ${TONE_SEGMENT_CLASS[sc.tone] ?? "bg-muted"}`}
              >
                {showInlineText ? (
                  <span className="truncate">
                    {sc.code} · {sc.probabilityPct.toFixed(1)}%
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* 5 scenario legend pills */}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {nearTerm.scenarios.map((sc) => (
            <div
              key={sc.id}
              className="bg-muted/35 flex items-center justify-between gap-2 rounded-md border px-2.5 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT_CLASS[sc.tone] ?? "bg-slate-500"}`}
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">
                    {sc.code}. {sc.shortLabel}
                  </div>
                  <div className="text-muted-foreground truncate text-[10px] tabular-nums">
                    SPX {sc.spxReturnRangePct[0]}% to {sc.spxReturnRangePct[1]}%
                  </div>
                </div>
              </div>
              <span className="font-mono text-sm font-bold tabular-nums">
                {sc.probabilityPct.toFixed(1)}%
              </span>
            </div>
          ))}
        </div>

        {/* Live Early Warning Lights */}
        <div className="bg-muted/25 rounded-lg border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Eye className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
              Live Early-Warning Lights
            </span>
            <span className="text-muted-foreground text-[11px]">
              QQQ beta: {nearTerm.qqqDownsideBeta.toFixed(2)}x{" "}
              {nearTerm.qqqBetaUsedFallback ? "(fallback)" : "(3Y empirical)"}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {displayedSignals.map((sig) => (
              <div
                key={`${sig.scenarioCode}-${sig.id}`}
                className="bg-card flex items-center justify-between gap-2 rounded border px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">
                    <span className="text-muted-foreground mr-1 font-mono">
                      [{sig.scenarioCode}]
                    </span>
                    {sig.label}
                  </div>
                  <div className="text-muted-foreground font-mono text-[11px] tabular-nums">
                    Now:{" "}
                    <span className="text-foreground font-semibold">{sig.currentValueLabel}</span>
                  </div>
                </div>
                <StatusChip status={sig.status} />
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
