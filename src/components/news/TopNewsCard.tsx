"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, ExternalLink, Minus, Newspaper } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatScorePoints } from "@/lib/format";
import type { NewsOverlaySummary, ScoredNewsStoryView } from "@/lib/news/types";

function DirectionBadge({ dir }: { dir: number }) {
  if (dir < 0) {
    return (
      <Badge variant="danger">
        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Higher risk</span>
      </Badge>
    );
  }
  if (dir > 0) {
    return (
      <Badge variant="success">
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Lower risk</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Neutral</span>
    </Badge>
  );
}

export function TopNewsCard({
  stories,
  overlay,
}: {
  stories: ScoredNewsStoryView[];
  overlay: NewsOverlaySummary;
}) {
  const top5 = stories.slice(0, 5);

  return (
    <Card data-testid="top-news-card">
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <CardTitle className="flex items-center gap-2">
              <Newspaper className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Top 5 Market-Moving News Stories</span>
            </CardTitle>
            <div>
              <Badge variant="outline" className="tabular-nums">
                News overlay {formatScorePoints(overlay.cappedOverlayPts, { signed: true })}
              </Badge>
            </div>
            <CardDescription>
              Ranked by largest score impact (limit ±0.25 per story, ±0.75 total) ·{" "}
              {overlay.classifierModeSummary}
            </CardDescription>
          </div>

          <Link
            href="/news"
            className="text-primary inline-flex shrink-0 items-center gap-1 text-[14px] font-medium underline-offset-4 hover:underline"
          >
            <span>All News &amp; Narratives</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {top5.length === 0 ? (
          <div className="text-muted-foreground bg-muted/25 rounded-xl border p-5 text-center text-[15px]">
            No news ingested yet. Visit{" "}
            <Link href="/news" className="underline">
              News Intelligence
            </Link>{" "}
            or click Sync to pull official Fed, BLS, SEC, and market wire feeds.
          </div>
        ) : (
          top5.map((st) => (
            <div
              key={st.id}
              className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 rounded-xl border p-4"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <DirectionBadge dir={st.directionForEquities} />
                  <Badge variant="outline">{st.eventLabel}</Badge>
                  <span className="text-muted-foreground text-[13px]">
                    {st.sourceName} · Severity {st.severity}/5 · Confidence{" "}
                    {Math.round(st.confidence * 100)}%
                    {st.corroborationCount > 1 ? ` · ${st.corroborationCount} sources` : ""}
                  </span>
                </div>

                <a
                  href={st.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground hover:text-primary inline-flex items-start gap-1.5 text-[15px] leading-snug font-semibold hover:underline"
                >
                  <span>{st.headline}</span>
                  <ExternalLink
                    className="mt-1 h-3.5 w-3.5 shrink-0 opacity-70"
                    aria-hidden="true"
                  />
                </a>

                <p className="text-muted-foreground max-w-[70ch] text-[14px] leading-[1.5]">
                  {st.oneSentenceWhy}
                </p>
              </div>

              <div className="shrink-0 text-right tabular-nums">
                <div
                  className={`text-[15px] font-bold ${
                    st.compositeContributionPts > 0
                      ? "text-red-700 dark:text-red-300"
                      : st.compositeContributionPts < 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-muted-foreground"
                  }`}
                >
                  {formatScorePoints(st.compositeContributionPts, { decimals: 3, signed: true })}
                </div>
                <div className="text-muted-foreground text-[12px]">score impact</div>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
