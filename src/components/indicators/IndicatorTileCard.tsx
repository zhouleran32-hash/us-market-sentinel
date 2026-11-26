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
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import {
  formatAsOf,
  formatIndicatorValue,
  formatNumber,
  formatPercent,
  formatRatio,
  formatScorePoints,
} from "@/lib/format";
import type { IndicatorTileView } from "@/lib/ingestion/store";
import type { DisplayTimezone } from "@/lib/time/market-hours";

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
        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Key Needed</span>
      </Badge>
    );
  } else if (tile.status === "unavailable") {
    statusBadge = (
      <Badge variant="danger">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Unavailable</span>
      </Badge>
    );
  } else if (tile.isStale) {
    statusBadge = (
      <Badge variant="warning">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Stale</span>
      </Badge>
    );
  } else if (tile.isEstimate) {
    statusBadge = (
      <Badge variant="info">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Estimate</span>
      </Badge>
    );
  } else if (tile.isDelayed) {
    statusBadge = (
      <Badge variant="info">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>15m Delayed</span>
      </Badge>
    );
  } else {
    statusBadge = (
      <Badge variant="success">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Fresh</span>
      </Badge>
    );
  }

  return (
    <Card className="relative flex flex-col justify-between">
      <CardHeader>
        {/* SPEC 2.16: Title alone on its line, badges underneath */}
        <CardTitle>{tile.label}</CardTitle>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusBadge}
            {tile.auditMeta?.usingProxy && tile.auditMeta.proxyLabel ? (
              <Badge variant="warning">{tile.auditMeta.proxyLabel}</Badge>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setExplainOpen((prev) => !prev)}
            aria-label={`Explain ${tile.label}`}
            aria-expanded={explainOpen}
            className="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md"
          >
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="text-muted-foreground text-[13px]">{tile.category}</div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Headline Value (tabular sans-serif, unit formatted consistently) */}
        <div className="text-[28px] leading-tight font-bold tracking-tight tabular-nums">
          {formatIndicatorValue(tile.value, tile.unit)}
        </div>

        {/* SPEC 2.17 CAPE Official Value & Age callout */}
        {tile.seriesId === "derived:CAPE_NOWCAST" && tile.auditMeta?.officialValue !== undefined ? (
          <div className="bg-muted/35 space-y-1 rounded-xl border p-3 text-[14px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Official Shiller CAPE</span>
              <span className="font-semibold">
                {formatRatio(tile.auditMeta.officialValue)} (
                {tile.auditMeta.officialDate
                  ? tile.auditMeta.officialDate.slice(0, 7)
                  : "unavailable"}
                )
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Official baseline age</span>
              <span
                className={`font-semibold ${
                  (tile.auditMeta.ageMonths ?? 0) > 6
                    ? "text-red-700 dark:text-red-300"
                    : "text-foreground"
                }`}
              >
                {tile.auditMeta.ageMonths ?? "—"}{" "}
                {tile.auditMeta.ageMonths === 1 ? "month" : "months"}
              </span>
            </div>
          </div>
        ) : null}

        {/* SPEC 2.17 Dual Equity Risk Premium (Trailing proxy vs Forward) */}
        {tile.seriesId === "derived:EQUITY_RISK_PREMIUM" && tile.auditMeta ? (
          <div className="bg-muted/35 grid grid-cols-2 gap-3 rounded-xl border p-3 text-[14px] tabular-nums">
            <div>
              <div className="text-muted-foreground text-[13px]">Trailing SPY proxy</div>
              <div className="font-semibold">
                {formatPercent(tile.auditMeta.trailingErpPct, { decimals: 2 })}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground text-[13px]">Forward P/E basis</div>
              <div className="font-semibold">
                {tile.auditMeta.forwardErpPct !== null
                  ? formatPercent(tile.auditMeta.forwardErpPct, { decimals: 2 })
                  : "Not entered"}
              </div>
            </div>
          </div>
        ) : null}

        {tile.auditMeta?.needsMonthlyReminder && tile.auditMeta.reminderText ? (
          <p className="text-[13px] leading-[1.45] text-amber-800 dark:text-amber-300">
            {tile.auditMeta.reminderText}
          </p>
        ) : null}

        {/* Never more than 2 values per row */}
        <div className="bg-muted/35 grid grid-cols-2 gap-3 rounded-xl border p-3 text-[14px] tabular-nums">
          <div>
            <div className="text-muted-foreground text-[13px]">1-day change</div>
            <div className="font-medium">
              {formatIndicatorValue(tile.change1d, tile.unit, { signed: true })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground text-[13px]">1-month change</div>
            <div className="font-medium">
              {formatIndicatorValue(tile.change1m, tile.unit, { signed: true })}
            </div>
          </div>
        </div>

        <IndicatorSparkline data={tile.sparkline} unit={tile.unit} label={tile.label} />

        {tile.value === null ? (
          <p className="text-[14px] leading-[1.45] text-amber-800 dark:text-amber-300">
            {tile.statusReason}
          </p>
        ) : null}

        <DetailsToggle label="Details & thresholds">
          <div className="space-y-2 text-[14px] tabular-nums">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-muted-foreground text-[13px]">1-week change</div>
                <div className="font-medium">
                  {formatIndicatorValue(tile.change1w, tile.unit, { signed: true })}
                </div>
              </div>
              {tile.risk ? (
                <div>
                  <div className="text-muted-foreground text-[13px]">Historical rank</div>
                  <div className="font-medium">
                    {tile.risk.percentilePct !== null
                      ? `${formatOrdinal(tile.risk.percentilePct)} percentile`
                      : "Unavailable"}
                  </div>
                </div>
              ) : null}
            </div>

            {tile.risk ? (
              <div className="grid grid-cols-2 gap-2 border-t pt-2">
                <div>
                  <div className="text-muted-foreground text-[13px]">Adds to score</div>
                  <div className="font-medium">
                    {formatScorePoints(tile.risk.contributionPts, { signed: true })}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground text-[13px]">Warning / Danger</div>
                  <div className="font-medium">
                    {formatNumber(tile.risk.warning, { decimals: 1 })} /{" "}
                    {formatNumber(tile.risk.danger, { decimals: 1 })}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </DetailsToggle>

        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[13px]">
          <span className="tabular-nums">
            Data as of {tile.asOfUtc ? formatAsOf(tile.asOfUtc, timezone) : "Unavailable"}
          </span>
          <a
            href={tile.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
          >
            <span>{tile.sourceName}</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        {explainOpen ? (
          <div className="bg-card absolute inset-x-3 top-14 z-20 rounded-xl border p-4 shadow-lg">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[15px] font-semibold">{tile.label}</span>
              <button
                type="button"
                onClick={() => setExplainOpen(false)}
                aria-label={`Close explanation for ${tile.label}`}
                className="text-muted-foreground hover:text-foreground cursor-pointer rounded p-1"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-2 text-[14px] leading-[1.5]">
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
