"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  Minus,
  Newspaper,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { NewsOverlaySummary, ScoredNewsStoryView } from "@/lib/news/types";

function DirectionBadge({ dir }: { dir: number }) {
  if (dir < 0) {
    return (
      <Badge variant="danger" className="gap-1 px-1.5 py-0 text-[10px]">
        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        <span>Risk Up</span>
      </Badge>
    );
  }
  if (dir > 0) {
    return (
      <Badge variant="success" className="gap-1 px-1.5 py-0 text-[10px]">
        <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
        <span>Risk Down</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1 px-1.5 py-0 text-[10px]">
      <Minus className="h-3 w-3" aria-hidden="true" />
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
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Newspaper className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Top 5 Market-Moving News Stories</span>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                Overlay {overlay.cappedOverlayPts >= 0 ? "+" : ""}
                {overlay.cappedOverlayPts.toFixed(2)} pts
              </Badge>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs">
              Ranked by |bounded score impact| (max ±0.25/story, ±0.75 total) ·{" "}
              {overlay.classifierModeSummary}
            </CardDescription>
          </div>

          <Link
            href="/news"
            className="text-primary inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
          >
            <span>All News &amp; Narratives</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-2 text-xs">
        {top5.length === 0 ? (
          <div className="text-muted-foreground bg-muted/25 rounded-lg border p-4 text-center">
            No news ingested yet. Visit{" "}
            <Link href="/news" className="underline">
              /news
            </Link>{" "}
            or click Sync to pull official Fed/BLS/SEC and news feeds.
          </div>
        ) : (
          top5.map((st) => (
            <div
              key={st.id}
              className="bg-muted/25 flex flex-col gap-1.5 rounded-lg border p-2.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <DirectionBadge dir={st.directionForEquities} />
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    {st.eventLabel}
                  </Badge>
                  <span className="text-muted-foreground text-[11px]">
                    {st.sourceName} · Sev {st.severity}/5 · Conf {Math.round(st.confidence * 100)}%
                    {st.corroborationCount > 1 ? ` · ${st.corroborationCount} sources` : ""}
                  </span>
                </div>
                <a
                  href={st.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground hover:text-primary inline-flex items-center gap-1 leading-snug font-medium hover:underline"
                >
                  <span>{st.headline}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                </a>
                <p className="text-muted-foreground text-[11px]">{st.oneSentenceWhy}</p>
              </div>

              <div className="shrink-0 text-right font-mono tabular-nums">
                <div
                  className={`text-sm font-bold ${
                    st.compositeContributionPts > 0
                      ? "text-rose-400"
                      : st.compositeContributionPts < 0
                        ? "text-emerald-400"
                        : "text-muted-foreground"
                  }`}
                >
                  {st.compositeContributionPts >= 0 ? "+" : ""}
                  {st.compositeContributionPts.toFixed(3)}
                </div>
                <div className="text-muted-foreground text-[10px]">score impact</div>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
