"use client";

import * as React from "react";
import { AlertTriangle, FileText, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAsOf } from "@/lib/format";
import type { DailyBriefingView } from "@/lib/news/types";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

interface ParsedSection {
  title: string;
  body: string;
}

function parseMarkdownSections(md: string): ParsedSection[] {
  const parts = md.split(/^##\s+/m).filter((p) => p.trim().length > 0);
  return parts.map((chunk) => {
    const firstNewline = chunk.indexOf("\n");
    if (firstNewline < 0) return { title: chunk.trim(), body: "" };
    return {
      title: chunk.slice(0, firstNewline).trim(),
      body: chunk.slice(firstNewline + 1).trim(),
    };
  });
}

export function DailyBriefingCard({
  briefing,
  timezone,
  currentCompositeScore,
  currentOverlayPts,
  onBriefingUpdated,
  compact = false,
}: {
  briefing: DailyBriefingView | null;
  timezone: DisplayTimezone;
  currentCompositeScore?: number;
  currentOverlayPts?: number;
  onBriefingUpdated?: (next: DailyBriefingView) => void;
  compact?: boolean;
}) {
  const [localBriefing, setLocalBriefing] = React.useState<DailyBriefingView | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const current =
    localBriefing && (!briefing || localBriefing.generatedAtUtc >= briefing.generatedAtUtc)
      ? localBriefing
      : briefing;

  async function handleGenerate() {
    setGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/news/briefing", { method: "POST" });
      if (!res.ok) throw new Error(`Briefing HTTP ${res.status}`);
      const json = (await res.json()) as { briefing: DailyBriefingView };
      setLocalBriefing(json.briefing);
      onBriefingUpdated?.(json.briefing);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to generate daily briefing.");
    } finally {
      setGenerating(false);
    }
  }

  const sections = React.useMemo(
    () => (current ? parseMarkdownSections(current.markdownBody) : []),
    [current]
  );

  // Detect when cached briefing numbers differ from current live Risk / News score (fixes Issue #1)
  const isOutOfSyncWithLive = React.useMemo(() => {
    if (!current || currentCompositeScore === undefined) return false;
    const scoreStr = currentCompositeScore.toFixed(2);
    const hasScoreMatch = current.markdownBody.includes(scoreStr);
    const hasOverlayMatch =
      currentOverlayPts === undefined ||
      current.markdownBody.includes(Math.abs(currentOverlayPts).toFixed(2));
    return !hasScoreMatch || !hasOverlayMatch;
  }, [current, currentCompositeScore, currentOverlayPts]);

  const displaySections = compact ? sections.slice(0, 4) : sections;

  return (
    <Card data-testid="daily-briefing-card">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <CardTitle className="flex items-center gap-2">
              <FileText className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Today&apos;s Daily Briefing</span>
            </CardTitle>
            {current ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="gap-1">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {current.generatorMode === "gemini"
                      ? "Gemini (JSON-grounded)"
                      : current.generatorMode === "anthropic"
                        ? "Anthropic (JSON-grounded)"
                        : "Verified Facts JSON"}
                  </span>
                </Badge>
                {isOutOfSyncWithLive ? (
                  <Badge variant="warning">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Saved before latest score update</span>
                  </Badge>
                ) : null}
              </div>
            ) : null}
            <CardDescription>
              {current
                ? `Saved ${formatAsOf(current.briefingDate)} · Generated ${formatDisplayTime(current.generatedAtUtc, timezone, true)}`
                : "No daily briefing stored yet"}
            </CardDescription>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={generating}
            onClick={() => void handleGenerate()}
            data-testid="generate-briefing-btn"
          >
            <RefreshCw
              className={`h-4 w-4 ${generating ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{generating ? "Generating..." : "Refresh Briefing"}</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {errorMsg ? (
          <div className="bg-destructive/10 text-destructive rounded-lg border px-3.5 py-2.5 text-[14px]">
            {errorMsg}
          </div>
        ) : null}

        {isOutOfSyncWithLive ? (
          <div className="rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-[14px] leading-[1.5] text-amber-900 dark:text-amber-200">
            This briefing reflects the earlier snapshot when it was generated. Click{" "}
            <strong className="font-semibold">Refresh Briefing</strong> above to update the text to
            match today’s latest risk score and news overlay.
          </div>
        ) : null}

        {!current ? (
          <div className="text-muted-foreground bg-muted/25 rounded-xl border p-5 text-center text-[15px]">
            Click <strong>Refresh Briefing</strong> to build and save today&apos;s JSON-grounded
            market-risk briefing into SQLite.
          </div>
        ) : (
          <div className="space-y-3">
            {displaySections.map((sec) => (
              <div key={sec.title} className="bg-muted/25 rounded-xl border p-4">
                <div className="text-foreground mb-1.5 text-[15px] font-semibold">{sec.title}</div>
                <div className="text-muted-foreground max-w-[70ch] text-[14px] leading-[1.55] whitespace-pre-line">
                  {sec.body}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
