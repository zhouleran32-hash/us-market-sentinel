"use client";

import * as React from "react";
import { CheckCircle2, ClipboardList, Plus, RefreshCw, Trash2 } from "lucide-react";
import { PredictionReliabilityChart } from "@/components/charts/PredictionReliabilityChart";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatAsOf, formatCount, formatNumber, formatPercent, formatScore } from "@/lib/format";
import type { PredictionDashboardPayload } from "@/lib/predictions/engine";
import { summarizePredictionLogPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface PredictionLogClientProps {
  initialPayload: PredictionDashboardPayload;
  timezone: DisplayTimezone;
}

function callTypeLabel(callType: string): string {
  switch (callType) {
    case "drawdown_10pct":
      return "S&P 500 drop ≥10%";
    case "drawdown_20pct":
      return "S&P 500 bear market drop ≥20%";
    case "positive_return":
      return "S&P 500 positive return";
    default:
      return callType;
  }
}

export function PredictionLogClient({ initialPayload, timezone }: PredictionLogClientProps) {
  const [payload, setPayload] = React.useState(initialPayload);
  const [callType, setCallType] = React.useState<
    "drawdown_10pct" | "drawdown_20pct" | "positive_return"
  >("drawdown_10pct");
  const [horizonDays, setHorizonDays] = React.useState("30");
  const [predictedProbPct, setPredictedProbPct] = React.useState("35");
  const [thesisNote, setThesisNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function handleResolveNow() {
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/predictions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve_now" }),
      });
      const json = (await res.json()) as PredictionDashboardPayload & {
        resolvedModelCount?: number;
        resolvedUserCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setMessage(
        `Checked due horizons cleanly (${formatCount(json.resolvedModelCount ?? 0, "model entry")} and ${formatCount(json.resolvedUserCount ?? 0, "journal forecast")} resolved).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Resolution failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitPrediction(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/predictions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callType,
          horizonDays: Number(horizonDays),
          predictedProbPct: Number(predictedProbPct),
          thesisNote: thesisNote.trim(),
        }),
      });
      const json = (await res.json()) as PredictionDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setThesisNote("");
      setMessage("Saved your forecast locally to track your Brier score over time.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save prediction");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteUserPred(id: number) {
    try {
      const res = await fetch(`/api/predictions?id=${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPayload((await res.json()) as PredictionDashboardPayload);
    } catch {
      setErrorMsg("Failed to delete entry");
    }
  }

  const stat3m =
    payload.horizonStats.find((h) => h.horizonLabel.includes("3M")) ?? payload.horizonStats[0];
  const tzDisplay = timezone === "America/New_York" ? "US Eastern Time" : "Hong Kong Time";
  const pageSummary = summarizePredictionLogPage({
    totalSnapshots: payload.entries.length,
    resolved3mCount: stat3m?.resolvedCount ?? 0,
    brier3m10: stat3m?.meanBrierScore ?? null,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Prediction Log & Journal"
        subtitle={`Daily close records of composite risk, forecast probabilities, and index levels with automatic horizon grading and Brier score tracking (${tzDisplay}).`}
        todaySummary={pageSummary}
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={handleResolveNow}
          >
            <RefreshCw className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Record today &amp; resolve due horizons</span>
          </Button>
        }
      />

      {message ? (
        <div className="rounded-lg border border-emerald-600/35 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-950 dark:text-emerald-200">
          {message}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="rounded-lg border border-red-600/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Horizon Calibration Cards */}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {payload.horizonStats.map((h) => (
          <Card key={h.horizonLabel} className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription className="text-sm">
                {h.horizonLabel
                  .replace("1M", "1-month")
                  .replace("3M", "3-month")
                  .replace("6M", "6-month")
                  .replace("12M", "12-month")
                  .replace("DD", "drop")}
              </CardDescription>
              <CardTitle className="text-2xl font-bold tabular-nums">
                Brier{" "}
                {h.meanBrierScore !== null
                  ? formatNumber(h.meanBrierScore, { decimals: 3 })
                  : "Pending"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground space-y-1 text-sm tabular-nums">
              <div>
                Hit rate:{" "}
                <strong className="text-foreground">
                  {h.hitRatePct !== null ? formatPercent(h.hitRatePct, { decimals: 1 }) : "—"}
                </strong>
              </div>
              <div>
                Average forecast:{" "}
                {h.avgPredictedProbPct !== null
                  ? formatPercent(h.avgPredictedProbPct, { decimals: 1 })
                  : "—"}{" "}
                ({formatCount(h.resolvedCount, "observation")})
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Reliability Calibration Chart + Personal Journal Form */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-lg">Model Prediction Reliability Chart</CardTitle>
            <CardDescription className="prose-measure text-sm leading-relaxed">
              Ideal calibration reference (slate) versus realized drawdown frequency (blue). Lower
              Brier scores indicate more accurate forecasts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PredictionReliabilityChart bins={payload.reliabilityBins} />
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ClipboardList
                className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
                aria-hidden="true"
              />
              <span>Log Personal Forecast (Local Journal)</span>
            </CardTitle>
            <CardDescription className="mt-1 text-sm leading-relaxed">
              Private local record benchmarked automatically against realized S&amp;P 500 outcomes.
            </CardDescription>
            <div className="mt-2">
              <Badge variant="outline" className="tabular-nums">
                Your Brier score:{" "}
                {payload.userMeanBrier !== null
                  ? formatNumber(payload.userMeanBrier, { decimals: 3 })
                  : "Pending"}{" "}
                ({payload.userResolvedCount} resolved)
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmitPrediction} className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-muted-foreground font-medium">Outcome forecast</span>
                  <select
                    aria-label="Prediction Outcome Call"
                    value={callType}
                    onChange={(e) => setCallType(e.target.value as typeof callType)}
                    className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
                  >
                    <option value="drawdown_10pct">S&amp;P 500 ≥10% drawdown</option>
                    <option value="drawdown_20pct">S&amp;P 500 ≥20% bear market drop</option>
                    <option value="positive_return">S&amp;P 500 positive return</option>
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-muted-foreground font-medium">Horizon (days)</span>
                  <Input
                    type="number"
                    min={7}
                    max={365}
                    aria-label="Prediction Horizon Days"
                    value={horizonDays}
                    onChange={(e) => setHorizonDays(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-muted-foreground font-medium">Probability (%)</span>
                  <Input
                    type="number"
                    min={1}
                    max={99}
                    aria-label="Prediction Probability"
                    value={predictedProbPct}
                    onChange={(e) => setPredictedProbPct(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
              </div>
              <label className="block space-y-1.5">
                <span className="text-muted-foreground font-medium">Reasoning / thesis note</span>
                <Input
                  required
                  placeholder="e.g., Expecting credit spread widening around next inflation release"
                  aria-label="Prediction Thesis Note"
                  value={thesisNote}
                  onChange={(e) => setThesisNote(e.target.value)}
                />
              </label>
              <Button type="submit" size="sm" disabled={saving}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Log Personal Prediction</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Personal Journal Table */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="text-lg">
            Your Prediction Journal ({payload.userJournal.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          {payload.userJournal.length === 0 ? (
            <div className="text-muted-foreground py-6 text-center text-sm">
              No personal forecasts logged yet. Add one above to compare your accuracy with the
              model.
            </div>
          ) : (
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs">
                  <th className="py-2.5 pr-3 font-medium">Date</th>
                  <th className="py-2.5 pr-3 font-medium">Outcome forecast</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Horizon</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Your forecast</th>
                  <th className="py-2.5 pr-3 font-medium">Thesis</th>
                  <th className="py-2.5 pr-3 font-medium">Outcome</th>
                  <th className="py-2.5 text-right font-medium">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {payload.userJournal.map((u) => (
                  <tr key={u.id} data-testid={`user-prediction-${u.id}`}>
                    <td className="py-2.5 pr-3 font-semibold">{formatAsOf(u.asOfDate)}</td>
                    <td className="py-2.5 pr-3">{callTypeLabel(u.callType)}</td>
                    <td className="py-2.5 pr-3 text-right">{formatCount(u.horizonDays, "day")}</td>
                    <td className="py-2.5 pr-3 text-right">
                      {formatPercent(u.predictedProbPct, { decimals: 0 })}
                    </td>
                    <td className="max-w-xs truncate py-2.5 pr-3">{u.thesisNote}</td>
                    <td className="py-2.5 pr-3">
                      {u.status === "resolved" ? (
                        <Badge variant={u.outcomeHit ? "success" : "outline"}>
                          Return{" "}
                          {u.realizedReturnPct !== null
                            ? formatPercent(u.realizedReturnPct, { decimals: 1, signed: true })
                            : "—"}{" "}
                          · Max drop{" "}
                          {u.realizedMaxDdPct !== null
                            ? formatPercent(u.realizedMaxDdPct, { decimals: 1, signed: true })
                            : "—"}{" "}
                          · Brier{" "}
                          {u.brierScore !== null
                            ? formatNumber(u.brierScore, { decimals: 3 })
                            : "—"}
                        </Badge>
                      ) : (
                        <Badge variant="outline">Pending</Badge>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteUserPred(u.id)}
                        aria-label={`Delete journal prediction ${u.id}`}
                      >
                        <Trash2
                          className="h-4 w-4 text-red-700 dark:text-red-300"
                          aria-hidden="true"
                        />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Automated Daily Model Prediction Log */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300"
              aria-hidden="true"
            />
            <span>Model Daily Forecast Archive ({payload.entries.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-xs">
                <th className="py-2.5 pr-3 font-medium">As-of date</th>
                <th className="py-2.5 pr-3 text-right font-medium">Composite risk</th>
                <th className="py-2.5 pr-3 text-right font-medium">S&amp;P 500</th>
                <th className="py-2.5 pr-3 text-right font-medium">≥10% drop (3 months)</th>
                <th className="py-2.5 pr-3 text-right font-medium">≥20% drop (3 months)</th>
                <th className="py-2.5 pr-3 font-medium">1-month outcome</th>
                <th className="py-2.5 pr-3 font-medium">3-month outcome</th>
                <th className="py-2.5 font-medium">Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y tabular-nums">
              {payload.entries.slice(0, 20).map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-semibold">{formatAsOf(r.asOfDate)}</td>
                  <td className="py-2.5 pr-3 text-right">{formatScore(r.compositeScore)}</td>
                  <td className="py-2.5 pr-3 text-right">
                    {formatNumber(r.spxLevel, { decimals: 1 })}
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    {formatPercent(r.p10_3m, { decimals: 1 })}
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    {formatPercent(r.p20_3m, { decimals: 1 })}
                  </td>
                  <td className="py-2.5 pr-3">
                    {r.outcome1mReturnPct !== null
                      ? `${formatPercent(r.outcome1mReturnPct, { decimals: 1, signed: true })} (max drop ${formatPercent(r.outcome1mMaxDdPct ?? 0, { decimals: 1, signed: true })})`
                      : "Pending"}
                  </td>
                  <td className="py-2.5 pr-3">
                    {r.outcome3mReturnPct !== null
                      ? `${formatPercent(r.outcome3mReturnPct, { decimals: 1, signed: true })} (max drop ${formatPercent(r.outcome3mMaxDdPct ?? 0, { decimals: 1, signed: true })})`
                      : "Pending"}
                  </td>
                  <td className="py-2.5">
                    <Badge
                      variant={
                        r.status === "resolved"
                          ? "success"
                          : r.status === "partially_resolved"
                            ? "info"
                            : "outline"
                      }
                    >
                      {r.status === "partially_resolved"
                        ? "Partially resolved"
                        : r.status === "resolved"
                          ? "Resolved"
                          : "Pending"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Quant Lab Promotion Decision Log (SPEC 2.22) */}
      <Card data-testid="prediction-log-quant-promotion-card">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">
                Quant Signal Consensus &amp; Promotion Decision Log
              </CardTitle>
              <CardDescription className="text-sm">
                Tracks whether &ldquo;Allow validated quant signals&rdquo; is active in Settings and
                records every promotion toggle decision alongside validated model checks.
              </CardDescription>
            </div>
            <Badge
              variant={
                payload.quantPromotionStatus.allowValidatedQuantSignals ? "success" : "outline"
              }
            >
              {payload.quantPromotionStatus.allowValidatedQuantSignals
                ? "Allow validated quant signals: ON"
                : "Allow validated quant signals: OFF"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {payload.quantPromotionAudit.length === 0 ? (
            <p className="text-muted-foreground">
              No manual promotion switches have been toggled yet; all{" "}
              {payload.quantPromotionStatus.latestEvaluatedCount} evaluated Quant Lab models remain
              isolated from headline composite risk.
            </p>
          ) : (
            <div className="space-y-2">
              {payload.quantPromotionAudit.slice(0, 8).map((entry) => (
                <div
                  key={`${entry.decidedAtUtc}-${entry.allowValidatedQuantSignals}`}
                  className="bg-muted/20 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{entry.note}</div>
                    <div className="text-muted-foreground text-xs">
                      Decision logged {formatAsOf(entry.decidedAtUtc, timezone)}
                    </div>
                  </div>
                  <Badge variant={entry.appliedAdjPts !== 0 ? "info" : "outline"}>
                    {entry.appliedAdjPts >= 0 ? "+" : ""}
                    {entry.appliedAdjPts.toFixed(2)} points applied
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
