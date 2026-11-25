"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, HelpCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CalibrationReport } from "@/lib/risk/calibration";

export function ProbabilityCardsRow({ calibration }: { calibration: CalibrationReport }) {
  return (
    <section aria-label="Calibrated historical drawdown probabilities" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Calibrated Drawdown Probabilities</h2>
          <p className="text-muted-foreground text-xs">
            1990+ Core model (score{" "}
            <span className="text-foreground font-mono font-medium tabular-nums">
              {calibration.currentCoreScore.toFixed(2)} / 10
            </span>{" "}
            in <span className="font-medium">{calibration.currentBucketLabel}</span>) · 90%
            block-bootstrap ranges
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <Link
            href="/methodology"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 underline underline-offset-4"
          >
            <span>Calibration &amp; ROC</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/history"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 underline underline-offset-4"
          >
            <span>History &amp; Analogs</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {calibration.headlineCards.map((card) => (
          <Card key={card.id} className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-sm leading-snug">{card.title}</CardTitle>
                {card.lowConfidence ? (
                  <Badge variant="warning" title={card.note}>
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    <span>Low Confidence</span>
                  </Badge>
                ) : (
                  <Badge variant="info" title={card.note}>
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>n = {card.independentEpisodes} eps</span>
                  </Badge>
                )}
              </div>
              <CardDescription className="text-xs">
                Bucket: {card.bucketLabel} ({card.sampleObs} weekly obs)
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div className="font-mono text-3xl font-bold tracking-tight tabular-nums">
                  {card.tiltedProbPct.toFixed(1)}%
                </div>
                <div className="text-muted-foreground font-mono text-xs tabular-nums">
                  Range: {card.tiltedRange[0].toFixed(1)}%–{card.tiltedRange[1].toFixed(1)}%
                </div>
              </div>

              <div className="bg-muted/40 space-y-1 rounded-lg border px-3 py-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Base empirical freq:</span>
                  <span className="font-mono font-medium tabular-nums">
                    {card.baseProbPct.toFixed(1)}% ({card.baseRange[0].toFixed(1)}–
                    {card.baseRange[1].toFixed(1)}%)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Independent episodes:</span>
                  <span className="font-mono font-medium tabular-nums">
                    {card.independentEpisodes} ({card.lowConfidence ? "<5 small sample" : "≥5"})
                  </span>
                </div>
              </div>

              <p className="text-muted-foreground flex items-start gap-1.5 text-[11px] leading-snug">
                <HelpCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{card.note}</span>
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
