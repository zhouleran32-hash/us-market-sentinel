"use client";

import * as React from "react";
import { FileText, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  onBriefingUpdated,
  compact = false,
}: {
  briefing: DailyBriefingView | null;
  timezone: DisplayTimezone;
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

  const displaySections = compact ? sections.slice(0, 4) : sections;

  return (
    <Card data-testid="daily-briefing-card">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="text-primary h-4 w-4" aria-hidden="true" />
              <span>Today&apos;s Daily Briefing</span>
            </CardTitle>
            <CardDescription className="mt-0.5 text-xs">
              {current
                ? `${current.briefingDate} · Generated ${formatDisplayTime(current.generatedAtUtc, timezone, true)}`
                : "No daily briefing stored yet"}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {current ? (
              <Badge variant="outline" className="gap-1 text-[10px]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>
                  {current.generatorMode === "gemini"
                    ? "Gemini (JSON-grounded)"
                    : current.generatorMode === "anthropic"
                      ? "Anthropic (JSON-grounded)"
                      : "Verified Facts JSON"}
                </span>
              </Badge>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={generating}
              onClick={() => void handleGenerate()}
              data-testid="generate-briefing-btn"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${generating ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{generating ? "Generating..." : "Refresh Briefing"}</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-2.5 text-xs">
        {errorMsg ? (
          <div className="bg-destructive/10 text-destructive rounded border px-2.5 py-1.5">
            {errorMsg}
          </div>
        ) : null}

        {!current ? (
          <div className="text-muted-foreground bg-muted/25 rounded-lg border p-4 text-center">
            Click <strong>Refresh Briefing</strong> to build and save today&apos;s JSON-grounded
            market-risk briefing into SQLite.
          </div>
        ) : (
          <div className="space-y-2.5">
            {displaySections.map((sec) => (
              <div key={sec.title} className="bg-muted/25 rounded-lg border px-3 py-2">
                <div className="text-foreground mb-0.5 font-semibold">{sec.title}</div>
                <div className="text-muted-foreground leading-relaxed whitespace-pre-line">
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
