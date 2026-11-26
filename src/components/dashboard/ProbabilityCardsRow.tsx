"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { formatCount, formatPercent, formatScore } from "@/lib/format";
import type { CalibrationReport } from "@/lib/risk/calibration";

function formatPlainFrequency(probPct: number): string {
  if (probPct >= 50) return "More than half the time from similar conditions";
  if (probPct >= 40) return "About 2 times in 5 from similar conditions";
  if (probPct >= 28 && probPct <= 38) return "About 1 time in 3 from similar conditions";
  if (probPct < 1) return "Fewer than 1 time in 100 from similar conditions";
  const ratio = Math.max(2, Math.round(100 / probPct));
  return `About 1 time in ${ratio} from similar conditions`;
}

export function ProbabilityCardsRow({ calibration }: { calibration: CalibrationReport }) {
  return (
    <section aria-label="Calibrated historical drawdown probabilities" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] leading-[1.25] font-semibold text-balance">
            Calibrated Drawdown Probabilities
          </h2>
          <p className="text-muted-foreground mt-1 max-w-[70ch] text-[15px] leading-[1.5]">
            1990+ Core model score{" "}
            <span className="text-foreground font-semibold tabular-nums">
              {formatScore(calibration.currentCoreScore)} out of 10
            </span>{" "}
            in <span className="font-medium">{calibration.currentBucketLabel}</span> · 90%
            uncertainty ranges
          </p>
        </div>

        <div className="flex items-center gap-4 text-[14px]">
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

      <div className="grid items-start gap-6 md:grid-cols-3">
        {calibration.headlineCards.map((card) => {
          const [lowPct, highPct] = card.tiltedRange;
          const barLeft = Math.max(0, Math.min(100, lowPct));
          const barWidth = Math.max(2, Math.min(100 - barLeft, highPct - lowPct));
          const baseDiffers = Math.abs(card.baseProbPct - card.tiltedProbPct) >= 0.05;

          return (
            <Card key={card.id} className="flex flex-col justify-between">
              <CardHeader>
                {/* SPEC 2.16 #1: Title alone cleanly, never wrapping beside a badge */}
                <CardTitle>{card.title}</CardTitle>
                <CardDescription>
                  Compared with {card.sampleObs.toLocaleString("en-US")} past weeks when risk was{" "}
                  {card.bucketLabel.replace(/^[0-9.–\-]+\s*/, "")} (
                  {card.bucketLabel.match(/^[0-9.–\-]+/)?.[0] ?? "5 to 7"})
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="space-y-2.5">
                  <div className="text-[44px] leading-none font-bold tracking-tight tabular-nums">
                    {formatPercent(card.tiltedProbPct, { decimals: 1 })}
                  </div>

                  {/* Thin low-to-high range bar directly under the big number */}
                  <div className="space-y-1">
                    <div
                      className="bg-muted relative h-2 w-full overflow-hidden rounded-full"
                      aria-label={`90% range from ${formatPercent(lowPct, { decimals: 1 })} to ${formatPercent(highPct, { decimals: 1 })}`}
                    >
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-sky-600/45 dark:bg-sky-400/50"
                        style={{ left: `${barLeft}%`, width: `${barWidth}%` }}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-1 rounded-full bg-sky-700 dark:bg-sky-300"
                        style={{ left: `${Math.min(99, Math.max(0, card.tiltedProbPct))}%` }}
                      />
                    </div>
                    <div className="text-muted-foreground flex items-center justify-between text-[13px] tabular-nums">
                      <span>Low {formatPercent(lowPct, { decimals: 1 })}</span>
                      <span>High {formatPercent(highPct, { decimals: 1 })}</span>
                    </div>
                  </div>
                </div>

                {/* One plain sentence */}
                <p className="text-foreground text-[15px] leading-[1.5]">
                  {formatPlainFrequency(card.tiltedProbPct)}
                </p>

                {baseDiffers ? (
                  <p className="text-muted-foreground text-[14px] tabular-nums">
                    Base {formatPercent(card.baseProbPct, { decimals: 1 })}, adjusted{" "}
                    {formatPercent(card.tiltedProbPct, { decimals: 1 })}
                  </p>
                ) : null}

                <DetailsToggle label="Methodology details">
                  <p className="text-muted-foreground text-[14px] leading-[1.5]">{card.note}</p>
                  <p className="text-muted-foreground text-[14px] tabular-nums">
                    Unadjusted historical rate: {formatPercent(card.baseProbPct, { decimals: 1 })}{" "}
                    (90% range {formatPercent(card.baseRange[0], { decimals: 1 })} to{" "}
                    {formatPercent(card.baseRange[1], { decimals: 1 })})
                  </p>
                </DetailsToggle>

                <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[13px]">
                  <span>
                    Based on {formatCount(card.independentEpisodes, "independent episode")}
                  </span>
                  {card.lowConfidence ? (
                    <Badge variant="warning">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Small sample</span>
                    </Badge>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
