"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, KeyRound, RefreshCw, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LlmCallRow, ProviderHealthRow, RawResponseRow } from "@/db/schema";
import type { SyncScope } from "@/lib/ingestion/sync";
import type { AppOperatingMode } from "@/lib/mode";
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

function renderStatusBadge(status: string) {
  switch (status) {
    case "healthy":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          <span>Healthy</span>
        </Badge>
      );
    case "unconfigured":
      return (
        <Badge variant="warning">
          <KeyRound className="h-3 w-3" aria-hidden="true" />
          <span>Key Needed</span>
        </Badge>
      );
    case "open_circuit":
      return (
        <Badge variant="danger">
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          <span>Circuit Open</span>
        </Badge>
      );
    default:
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">System &amp; Provider Health</h1>
          <p className="text-muted-foreground text-sm">
            Last fetch success/failure, circuit breakers, endpoint audit dates, and sanitized raw
            response logs.
          </p>
        </div>

        {data.mode !== "DEMO" ? (
          <Button type="button" onClick={() => triggerSync("all")} disabled={syncingScope !== null}>
            <RefreshCw
              className={`h-4 w-4 ${syncingScope === "all" ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{syncingScope === "all" ? "Syncing All..." : "Refresh All Feeds"}</span>
          </Button>
        ) : null}
      </div>

      {banner ? (
        <div role="status" className="bg-card rounded-lg border px-4 py-2.5 text-sm">
          {banner}
        </div>
      ) : null}

      {/* Summary Stats */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Populated Series</CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-2xl font-semibold tabular-nums">
            {data.populatedSeriesCount} / {data.totalCatalogSeries}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Stored SQLite Points</CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-2xl font-semibold tabular-nums">
            {data.seriesPointCount.toLocaleString("en-US")}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">In-Process Scheduler</CardTitle>
          </CardHeader>
          <CardContent>
            {data.schedulerRunning ? (
              <Badge variant="success">Active (node-cron)</Badge>
            ) : (
              <Badge variant="outline">
                {data.mode === "DEMO" ? "Paused in DEMO mode" : "Standby"}
              </Badge>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Provider Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {data.providers.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="text-muted-foreground py-8 text-center text-sm">
              No provider sync has recorded yet. Click Refresh All Feeds to verify live sources.
            </CardContent>
          </Card>
        ) : (
          data.providers.map((p) => {
            const scope = PROVIDER_SCOPE_MAP[p.provider];
            return (
              <Card key={p.provider}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="capitalize">{p.provider.replace("_", " ")}</CardTitle>
                    {renderStatusBadge(p.status)}
                  </div>
                  <CardDescription>
                    Endpoint verified: {p.lastVerifiedDate ?? "2026-11-25"} • Latency:{" "}
                    {p.lastLatencyMs !== null ? `${p.lastLatencyMs} ms` : "—"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Last Success:</span>
                    <span className="font-mono tabular-nums">
                      {p.lastSuccessAt
                        ? formatDisplayTime(p.lastSuccessAt, timezone, true)
                        : "Never"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Last Failure:</span>
                    <span className="font-mono tabular-nums">
                      {p.lastFailureAt
                        ? formatDisplayTime(p.lastFailureAt, timezone, true)
                        : "None"}
                    </span>
                  </div>
                  {p.lastError ? (
                    <p className="rounded bg-amber-500/10 p-2 text-amber-800 dark:text-amber-300">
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
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent External Fetch Log</CardTitle>
          <CardDescription>
            Sanitized audit trail stored in SQLite for parser debugging (keys stripped).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.recentLogs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No external fetches logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-muted-foreground border-b">
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="py-2 pr-3 font-medium">Provider</th>
                    <th className="py-2 pr-3 font-medium">Series</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.recentLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 font-mono whitespace-nowrap tabular-nums">
                        {formatDisplayTime(log.fetchedAt, timezone, true)}
                      </td>
                      <td className="py-2 pr-3 font-medium">{log.provider}</td>
                      <td className="py-2 pr-3 font-mono">{log.seriesId ?? "batch"}</td>
                      <td className="py-2 pr-3 font-mono">{log.statusCode ?? "—"}</td>
                      <td className="text-muted-foreground max-w-md truncate py-2">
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

      {/* LLM Classifier & Daily Briefing Audit Log (SPEC 2.13) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">LLM Classification &amp; Briefing Call Log</CardTitle>
          <CardDescription>
            Tracks token usage, estimated USD cost, schema validation status, and budget guardrails
            (no raw API keys or story prompts stored).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.recentLlmCalls.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No remote LLM API calls logged yet (using free keyword lexicon and verified JSON
              templates until an AI key is configured).
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-muted-foreground border-b">
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="py-2 pr-3 font-medium">Provider / Model</th>
                    <th className="py-2 pr-3 font-medium">Purpose</th>
                    <th className="py-2 pr-3 text-right font-medium">Tokens (In/Out)</th>
                    <th className="py-2 pr-3 text-right font-medium">Est. Cost</th>
                    <th className="py-2 font-medium">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono tabular-nums">
                  {data.recentLlmCalls.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {formatDisplayTime(c.calledAtUtc, timezone, true)}
                      </td>
                      <td className="py-2 pr-3 font-sans">
                        {c.provider} ({c.model})
                      </td>
                      <td className="py-2 pr-3">{c.purpose}</td>
                      <td className="py-2 pr-3 text-right">
                        {c.promptTokens} / {c.completionTokens}
                      </td>
                      <td className="py-2 pr-3 text-right">${c.estimatedCostUsd.toFixed(5)}</td>
                      <td className="py-2 font-sans">{c.validationStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
