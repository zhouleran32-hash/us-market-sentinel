"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  KeyRound,
  X,
} from "lucide-react";
import { IndicatorSparkline } from "@/components/charts/IndicatorSparkline";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { IndicatorTileView } from "@/lib/ingestion/store";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

function formatNumber(val: number | null, unit: string): string {
  if (val === null) return "N/A";
  if (unit === "claims" || unit === "bps") {
    return Math.round(val).toLocaleString("en-US");
  }
  if (unit === "USD B") {
    return val.toLocaleString("en-US", { maximumFractionDigits: 1 });
  }
  if (unit === "ratio") {
    return val.toFixed(3);
  }
  return val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDelta(val: number | null, unit: string): string {
  if (val === null) return "—";
  const sign = val > 0 ? "+" : "";
  if (unit === "claims") return `${sign}${Math.round(val).toLocaleString("en-US")}`;
  if (unit === "ratio") return `${sign}${val.toFixed(3)}`;
  if (unit === "bps") return `${sign}${val.toFixed(0)} bps`;
  return `${sign}${val.toFixed(2)}`;
}

function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function IndicatorTileCard({
  tile,
  timezone,
}: {
  tile: IndicatorTileView;
  timezone: DisplayTimezone;
}) {
  const [explainOpen, setExplainOpen] = React.useState(false);

  let statusBadge: React.ReactNode;
  if (tile.status === "key_missing") {
    statusBadge = (
      <Badge variant="warning">
        <KeyRound className="h-3 w-3" aria-hidden="true" />
        <span>Key Needed</span>
      </Badge>
    );
  } else if (tile.status === "unavailable") {
    statusBadge = (
      <Badge variant="danger">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        <span>N/A</span>
      </Badge>
    );
  } else if (tile.isStale) {
    statusBadge = (
      <Badge variant="warning">
        <Clock className="h-3 w-3" aria-hidden="true" />
        <span>Stale</span>
      </Badge>
    );
  } else if (tile.isEstimate) {
    statusBadge = (
      <Badge variant="info">
        <Clock className="h-3 w-3" aria-hidden="true" />
        <span>Estimate</span>
      </Badge>
    );
  } else if (tile.isDelayed) {
    statusBadge = (
      <Badge variant="info">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>15m Delayed</span>
      </Badge>
    );
  } else {
    statusBadge = (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>Fresh</span>
      </Badge>
    );
  }

  return (
    <Card className="relative flex flex-col justify-between">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-sm leading-snug">{tile.label}</CardTitle>
            <div className="text-muted-foreground text-[11px]">{tile.category}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {statusBadge}
            <button
              type="button"
              onClick={() => setExplainOpen((prev) => !prev)}
              aria-label={`Explain ${tile.label}`}
              aria-expanded={explainOpen}
              className="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <div className="font-mono text-2xl font-semibold tabular-nums">
            {formatNumber(tile.value, tile.unit)}{" "}
            <span className="text-muted-foreground text-xs font-normal">{tile.unit}</span>
          </div>
        </div>

        {/* 1D / 1W / 1M Changes */}
        <div className="bg-muted/40 grid grid-cols-3 gap-1 rounded-lg border px-2.5 py-1.5 text-[11px]">
          <div>
            <span className="text-muted-foreground block">1D</span>
            <span className="font-mono tabular-nums">{formatDelta(tile.change1d, tile.unit)}</span>
          </div>
          <div>
            <span className="text-muted-foreground block">1W</span>
            <span className="font-mono tabular-nums">{formatDelta(tile.change1w, tile.unit)}</span>
          </div>
          <div>
            <span className="text-muted-foreground block">1M</span>
            <span className="font-mono tabular-nums">{formatDelta(tile.change1m, tile.unit)}</span>
          </div>
        </div>

        {tile.risk ? (
          <div className="bg-muted/30 grid grid-cols-3 gap-1 rounded-lg border px-2.5 py-1.5 text-[11px]">
            <div>
              <span className="text-muted-foreground block">Pct Rank</span>
              <span className="font-mono tabular-nums">
                {tile.risk.percentilePct !== null ? formatOrdinal(tile.risk.percentilePct) : "—"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Score Pts</span>
              <span className="font-mono tabular-nums">
                +{tile.risk.contributionPts.toFixed(3)}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Warn / Dng</span>
              <span className="font-mono tabular-nums">
                {tile.risk.warning} / {tile.risk.danger}
              </span>
            </div>
          </div>
        ) : null}

        <IndicatorSparkline data={tile.sparkline} unit={tile.unit} label={tile.label} />

        {tile.value === null ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">{tile.statusReason}</p>
        ) : null}

        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]">
          <span className="font-mono tabular-nums">
            {tile.asOfUtc ? formatDisplayTime(tile.asOfUtc, timezone, true) : "No observation"}
          </span>
          <a
            href={tile.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 underline underline-offset-2 hover:opacity-80"
          >
            <span>{tile.sourceName}</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        {explainOpen ? (
          <div className="bg-card absolute inset-x-3 top-12 z-20 rounded-xl border p-3.5 shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">{tile.label}</span>
              <button
                type="button"
                onClick={() => setExplainOpen(false)}
                aria-label={`Close explanation for ${tile.label}`}
                className="text-muted-foreground hover:text-foreground cursor-pointer rounded p-1"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              <p>
                <strong className="text-foreground">What it is:</strong>{" "}
                <span className="text-muted-foreground">{tile.explain.definition}</span>
              </p>
              <p>
                <strong className="text-foreground">Why it matters:</strong>{" "}
                <span className="text-muted-foreground">{tile.explain.whyItMatters}</span>
              </p>
              <p>
                <strong className="text-foreground">Context:</strong>{" "}
                <span className="text-muted-foreground">{tile.explain.historicalContext}</span>
              </p>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
