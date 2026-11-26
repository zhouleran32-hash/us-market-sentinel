"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LlmCallRow, ProviderHealthRow, RawResponseRow } from "@/db/schema";
import { formatAsOf, formatCount, formatCurrency, formatNumber } from "@/lib/format";
import type { ProviderFreshnessWarning } from "@/lib/ingestion/store";
import type { SyncScope } from "@/lib/ingestion/sync";
import type { AppOperatingMode } from "@/lib/mode";
import type { ModelSanityReport } from "@/lib/risk/sanity";
import { summarizeHealthPage } from "@/lib/summary/page-summaries";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

interface HealthClientProps {
  initialData: {
    mode: AppOperatingMode;
    hasFredKey: boolean;
    schedulerRunning: boolean;
    providers: ProviderHealthRow[];
    recentLogs: RawResponseRow[];
    recentLlmCalls: LlmCallRow[];
    seriesPointCount: number;
    populatedSeriesCount: number;
    totalCatalogSeries: number;
    freshnessByProvider?: ProviderFreshnessWarning[];
    sanityReport?: ModelSanityReport | null;
  };
  timezone: DisplayTimezone;
}

const PROVIDER_SCOPE_MAP: Record<string, SyncScope | undefined> = {
  yahoo: "yahoo",
  cboe: "cboe",
  fred: "fred",
  shiller: "valuation",
  ssga: "valuation",
};

const PROVIDER_LABELS: Record<string, string> = {
  yahoo: "Yahoo Finance (Equities & Yields)",
  cboe: "CBOE Volatility Indices",
  fred: "Federal Reserve (FRED)",
  shiller: "Shiller CAPE Dataset",
  ssga: "SSGA Sector ETFs",
  derived: "Derived Risk Calculations",
};

function providerDisplayName(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider.replace(/_/g, " ");
}

function renderStatusBadge(status: string, isStaleData?: boolean) {
  if (isStaleData) {
    return (
      <Badge variant="warning" className="gap-1">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Stale observations</span>
      </Badge>
    );
  }
  switch (status) {
    case "healthy":
      return (
        <Badge variant="success" className="gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Healthy</span>
        </Badge>
      );
    case "unconfigured":
      return (
        <Badge variant="warning" className="gap-1">
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Key needed</span>
        </Badge>
      );
    case "open_circuit":
      return (
        <Badge variant="danger" className="gap-1">
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Circuit open</span>
        </Badge>
      );
    default:
      return (
        <Badge variant="warning" className="gap-1">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Degraded</span>
        </Badge>
      );
  }
}

export function HealthClient({ initialData, timezone }: HealthClientProps) {
  const [data, setData] = React.useState(initialData);
  const [syncingScope, setSyncingScope] = React.useState<SyncScope | null>(null);
  const [banner, setBanner] = React.useState<string | null>(null);

  async function refreshView() {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as HealthClientProps["initialData"];
      setData(json);
    }
  }

  async function triggerSync(scope: SyncScope) {
    setSyncingScope(scope);
    setBanner(null);
    try {
      const res = await fetch("/api/ingest/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setBanner(json.error ?? "Sync failed.");
        return;
      }
      setBanner(`Completed sync for "${scope}".`);
      await refreshView();
    } finally {
      setSyncingScope(null);
    }
  }

  const freshnessMap = new Map((data.freshnessByProvider ?? []).map((f) => [f.provider, f]));
  const staleFreshnessCount = (data.freshnessByProvider ?? []).filter((f) => f.stale).length;
  const unhealthyProviderCount = data.providers.filter(
    (p) => p.status !== "healthy" || Boolean(freshnessMap.get(p.provider)?.stale)
  ).length;
  const healthyCount = Math.max(0, data.providers.length - unhealthyProviderCount);
  const sanityFailedCount = data.sanityReport?.failedCount ?? 0;

  const pageSummary = summarizeHealthPage({
    healthyCount,
    totalProviders: data.providers.length,
    staleOrFailedCount: Math.max(unhealthyProviderCount, staleFreshnessCount),
    sanityFailedCount,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="System & Provider Health"
        subtitle="Feed reliability, observation freshness warnings, post-calculation model sanity checks, and external fetch logs."
        todaySummary={pageSummary}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/audit"
              className="hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
            >
              Open Data Audit &amp; Cross-Checks
            </Link>
            {data.mode !== "DEMO" ? (
              <Button
                type="button"
                onClick={() => triggerSync("all")}
                disabled={syncingScope !== null}
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncingScope === "all" ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{syncingScope === "all" ? "Syncing all feeds..." : "Refresh all feeds"}</span>
              </Button>
            ) : null}
          </div>
        }
      />

      {banner ? (
        <div role="status" className="bg-card rounded-lg border px-4 py-3 text-sm font-medium">
          {banner}
        </div>
      ) : null}

      {/* Summary Stats */}
      <div className="grid items-start gap-6 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Populated data series</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold tabular-nums">
            {data.populatedSeriesCount} of {data.totalCatalogSeries}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Stored database observations</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold tabular-nums">
            {formatNumber(data.seriesPointCount, { decimals: 0 })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Background scheduler</CardTitle>
          </CardHeader>
          <CardContent>
            {data.schedulerRunning ? (
              <Badge variant="success">Active (automated updates)</Badge>
            ) : (
              <Badge variant="outline">
                {data.mode === "DEMO" ? "Paused in demo mode" : "Standby"}
              </Badge>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Model Sanity Checks (2.17) */}
      <Card data-testid="health-sanity-card">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck
                  className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300"
                  aria-hidden="true"
                />
                <span>Model Probability &amp; Score Sanity Checks</span>
              </CardTitle>
              <CardDescription className="mt-1 text-sm">
                Automated mathematical invariants checked after every risk recalculation.
              </CardDescription>
            </div>
            {data.sanityReport ? (
              <Badge variant={data.sanityReport.passedAll ? "success" : "danger"}>
                {data.sanityReport.passedAll
                  ? "All sanity rules passing"
                  : `${formatCount(data.sanityReport.failedCount, "rule")} failed`}
              </Badge>
            ) : (
              <Badge variant="outline">Not yet evaluated</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {data.sanityReport ? (
            <>
              <div className="text-muted-foreground text-xs">
                Last checked {formatDisplayTime(data.sanityReport.checkedAtUtc, timezone)}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {data.sanityReport.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className={`rounded-lg border p-3.5 ${
                      chk.passed
                        ? "border-emerald-600/30 bg-emerald-500/5"
                        : "border-red-600/40 bg-red-500/10"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{chk.label}</span>
                      <Badge variant={chk.passed ? "success" : "danger"}>
                        {chk.passed ? "Pass" : "Fail"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">
                      {chk.detail}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              Run a risk calculation or sync feeds to populate mathematical sanity checks.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Provider Cards with Real Observation Freshness */}
      <div className="grid items-start gap-6 md:grid-cols-2">
        {data.providers.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="text-muted-foreground py-8 text-center text-sm">
              No provider sync recorded yet. Click &ldquo;Refresh all feeds&rdquo; to verify live
              sources.
            </CardContent>
          </Card>
        ) : (
          data.providers.map((p) => {
            const scope = PROVIDER_SCOPE_MAP[p.provider];
            const fresh = freshnessMap.get(p.provider);
            return (
              <Card key={p.provider} className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg">{providerDisplayName(p.provider)}</CardTitle>
                  <CardDescription className="text-sm">
                    Endpoint audited{" "}
                    {p.lastVerifiedDate ? formatAsOf(p.lastVerifiedDate) : "2026-11-25"} · Latency{" "}
                    <span className="tabular-nums">
                      {p.lastLatencyMs !== null
                        ? `${formatNumber(p.lastLatencyMs, { decimals: 0 })} milliseconds`
                        : "—"}
                    </span>
                  </CardDescription>
                  <div className="mt-2">{renderStatusBadge(p.status, fresh?.stale)}</div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                    <span className="text-muted-foreground">Last successful sync</span>
                    <span className="tabular-nums">
                      {p.lastSuccessAt ? formatDisplayTime(p.lastSuccessAt, timezone) : "Never"}
                    </span>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                    <span className="text-muted-foreground">Last failure</span>
                    <span className="tabular-nums">
                      {p.lastFailureAt
                        ? formatDisplayTime(p.lastFailureAt, timezone)
                        : "None recorded"}
                    </span>
                  </div>
                  {fresh ? (
                    <div
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        fresh.stale
                          ? "border-amber-600/40 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                          : "bg-muted/30 text-muted-foreground"
                      }`}
                    >
                      {fresh.note}
                    </div>
                  ) : null}
                  {p.lastError ? (
                    <p className="rounded-lg border border-amber-600/40 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200">
                      {p.lastError}
                    </p>
                  ) : null}
                  {scope && data.mode !== "DEMO" ? (
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={syncingScope !== null}
                        onClick={() => triggerSync(scope)}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${syncingScope === scope ? "animate-spin" : ""}`}
                          aria-hidden="true"
                        />
                        <span>Sync {p.provider}</span>
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      {/* Recent Sanitized Raw Response Audit Table */}
      <DetailsToggle label={`Recent external fetch log (${data.recentLogs.length} entries)`}>
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Recent External Fetch Log</CardTitle>
            <CardDescription className="text-sm">
              Sanitized audit trail stored in SQLite for parser inspection (API keys stripped).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentLogs.length === 0 ? (
              <p className="text-muted-foreground text-sm">No external fetches logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-muted-foreground border-b text-xs">
                      <th className="py-2.5 pr-3 font-medium">Time</th>
                      <th className="py-2.5 pr-3 font-medium">Provider</th>
                      <th className="py-2.5 pr-3 font-medium">Series</th>
                      <th className="py-2.5 pr-3 text-right font-medium">HTTP status</th>
                      <th className="py-2.5 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {data.recentLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          {formatDisplayTime(log.fetchedAt, timezone)}
                        </td>
                        <td className="py-2.5 pr-3 font-medium">{log.provider}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs">{log.seriesId ?? "batch"}</td>
                        <td className="py-2.5 pr-3 text-right">{log.statusCode ?? "—"}</td>
                        <td className="text-muted-foreground max-w-md truncate py-2.5">
                          {log.errorMessage ?? log.endpoint}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </DetailsToggle>

      {/* LLM Classifier & Daily Briefing Audit Log */}
      <DetailsToggle
        label={`Language-model classification & briefing log (${data.recentLlmCalls.length} calls)`}
      >
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">
              Language-Model Classification &amp; Briefing Log
            </CardTitle>
            <CardDescription className="text-sm">
              Tracks token usage, estimated US dollar cost, schema validation status, and budget
              limits.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentLlmCalls.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No external language-model API calls logged yet (using local rules and verified data
                templates).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-muted-foreground border-b text-xs">
                      <th className="py-2.5 pr-3 font-medium">Time</th>
                      <th className="py-2.5 pr-3 font-medium">Provider / Model</th>
                      <th className="py-2.5 pr-3 font-medium">Purpose</th>
                      <th className="py-2.5 pr-3 text-right font-medium">Tokens (in / out)</th>
                      <th className="py-2.5 pr-3 text-right font-medium">Estimated cost</th>
                      <th className="py-2.5 font-medium">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {data.recentLlmCalls.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          {formatDisplayTime(c.calledAtUtc, timezone)}
                        </td>
                        <td className="py-2.5 pr-3">
                          {c.provider} ({c.model})
                        </td>
                        <td className="py-2.5 pr-3">{c.purpose}</td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatNumber(c.promptTokens, { decimals: 0 })} /{" "}
                          {formatNumber(c.completionTokens, { decimals: 0 })}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {formatCurrency(c.estimatedCostUsd, { decimals: 5 })}
                        </td>
                        <td className="py-2.5">{c.validationStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </DetailsToggle>
    </div>
  );
}
