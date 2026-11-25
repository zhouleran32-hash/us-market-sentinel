"use client";

import * as React from "react";
import { CheckCircle2, ClipboardList, Plus, RefreshCw, Trash2 } from "lucide-react";
import { PredictionReliabilityChart } from "@/components/charts/PredictionReliabilityChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PredictionDashboardPayload } from "@/lib/predictions/engine";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface PredictionLogClientProps {
  initialPayload: PredictionDashboardPayload;
  timezone: DisplayTimezone;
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
        `Checked due horizons cleanly (resolved ${json.resolvedModelCount ?? 0} model entries, ${json.resolvedUserCount ?? 0} journal predictions).`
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
      setMessage("Logged your personal forecast locally to compare Brier scores.");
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Prediction Log & Journal</h1>
          <p className="text-muted-foreground text-sm">
            Daily close snapshots of Composite Risk, calibrated probabilities, and SPX/QQQ levels
            with automatic horizon resolution and Brier score tracking ({timezone}).
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={handleResolveNow}
        >
          <RefreshCw className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>Record Today & Resolve Due Horizons</span>
        </Button>
      </div>

      {message ? (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Horizon Calibration Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {payload.horizonStats.map((h) => (
          <Card key={h.horizonLabel}>
            <CardHeader className="pb-1">
              <CardDescription className="text-xs">{h.horizonLabel}</CardDescription>
              <CardTitle className="font-mono text-xl">
                Brier {h.meanBrierScore !== null ? h.meanBrierScore.toFixed(3) : "Pending"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground space-y-0.5 font-mono text-xs">
              <div>Hit Rate: {h.hitRatePct !== null ? `${h.hitRatePct.toFixed(1)}%` : "—"}</div>
              <div>
                Avg Pred:{" "}
                {h.avgPredictedProbPct !== null ? `${h.avgPredictedProbPct.toFixed(1)}%` : "—"} (
                {h.resolvedCount} obs)
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Reliability Calibration Chart + Personal Journal Form */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">Model Prediction Reliability Chart</CardTitle>
            <CardDescription className="text-xs">
              Forecast probability bin (slate) vs realized empirical hit rate (sky blue). Lower
              Brier scores indicate sharper probability calibration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PredictionReliabilityChart bins={payload.reliabilityBins} />
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="h-4 w-4 text-sky-500" />
                <span>Log Personal Forecast (Local Journal)</span>
              </CardTitle>
              <Badge variant="outline">
                Your Brier:{" "}
                {payload.userMeanBrier !== null ? payload.userMeanBrier.toFixed(3) : "Pending"} (
                {payload.userResolvedCount} resolved)
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Private local record benchmarked automatically against realized S&P 500 outcomes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmitPrediction} className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium">Outcome Call</span>
                  <select
                    aria-label="Prediction Outcome Call"
                    value={callType}
                    onChange={(e) => setCallType(e.target.value as typeof callType)}
                    className="border-input bg-background h-10 w-full rounded-md border px-2 text-xs"
                  >
                    <option value="drawdown_10pct">SPX ≥10% Drawdown</option>
                    <option value="drawdown_20pct">SPX ≥20% Bear Drop</option>
                    <option value="positive_return">SPX Positive Return</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium">Horizon (Days)</span>
                  <Input
                    type="number"
                    min={7}
                    max={365}
                    aria-label="Prediction Horizon Days"
                    value={horizonDays}
                    onChange={(e) => setHorizonDays(e.target.value)}
                    className="font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground font-medium">Your Probability (%)</span>
                  <Input
                    type="number"
                    min={1}
                    max={99}
                    aria-label="Prediction Probability"
                    value={predictedProbPct}
                    onChange={(e) => setPredictedProbPct(e.target.value)}
                    className="font-mono"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-muted-foreground font-medium">Reasoning / Thesis Note</span>
                <Input
                  required
                  placeholder="e.g., Expecting credit widening into next month's CPI"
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
          <CardTitle className="text-base">
            Your Prediction Journal ({payload.userJournal.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          {payload.userJournal.length === 0 ? (
            <div className="text-muted-foreground py-4 text-center text-xs">
              No personal predictions logged yet. Add one above to compare your accuracy vs the
              model!
            </div>
          ) : (
            <table className="w-full min-w-[660px] text-left text-xs">
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Call</th>
                  <th className="py-2 pr-3 font-medium">Horizon</th>
                  <th className="py-2 pr-3 font-medium">Prob</th>
                  <th className="py-2 pr-3 font-medium">Thesis</th>
                  <th className="py-2 pr-3 font-medium">Outcome</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {payload.userJournal.map((u) => (
                  <tr key={u.id} data-testid={`user-prediction-${u.id}`}>
                    <td className="py-2 pr-3 font-mono">{u.asOfDate}</td>
                    <td className="py-2 pr-3">{u.callType}</td>
                    <td className="py-2 pr-3 font-mono">{u.horizonDays}d</td>
                    <td className="py-2 pr-3 font-mono">{u.predictedProbPct}%</td>
                    <td className="max-w-xs truncate py-2 pr-3">{u.thesisNote}</td>
                    <td className="py-2 pr-3">
                      {u.status === "resolved" ? (
                        <Badge variant={u.outcomeHit ? "success" : "outline"}>
                          Ret {u.realizedReturnPct}% · MaxDD {u.realizedMaxDdPct}% · Brier{" "}
                          {u.brierScore}
                        </Badge>
                      ) : (
                        <Badge variant="outline">Pending</Badge>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteUserPred(u.id)}
                        aria-label={`Delete journal prediction ${u.id}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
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
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <span>Model Daily Forecast Archive ({payload.entries.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="text-muted-foreground border-b">
                <th className="py-2 pr-3 font-medium">As-Of Date</th>
                <th className="py-2 pr-3 font-medium">Composite</th>
                <th className="py-2 pr-3 font-medium">SPX</th>
                <th className="py-2 pr-3 font-medium">P(10% 3M)</th>
                <th className="py-2 pr-3 font-medium">P(20% 3M)</th>
                <th className="py-2 pr-3 font-medium">1M Outcome</th>
                <th className="py-2 pr-3 font-medium">3M Outcome</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {payload.entries.slice(0, 20).map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 font-mono font-semibold">{r.asOfDate}</td>
                  <td className="py-2 pr-3 font-mono">{r.compositeScore.toFixed(2)}</td>
                  <td className="py-2 pr-3 font-mono">{r.spxLevel.toFixed(1)}</td>
                  <td className="py-2 pr-3 font-mono">{r.p10_3m.toFixed(1)}%</td>
                  <td className="py-2 pr-3 font-mono">{r.p20_3m.toFixed(1)}%</td>
                  <td className="py-2 pr-3 font-mono">
                    {r.outcome1mReturnPct !== null
                      ? `${r.outcome1mReturnPct >= 0 ? "+" : ""}${r.outcome1mReturnPct}% (DD ${r.outcome1mMaxDdPct}%)`
                      : "Pending"}
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {r.outcome3mReturnPct !== null
                      ? `${r.outcome3mReturnPct >= 0 ? "+" : ""}${r.outcome3mReturnPct}% (DD ${r.outcome3mMaxDdPct}%)`
                      : "Pending"}
                  </td>
                  <td className="py-2">
                    <Badge
                      variant={
                        r.status === "resolved"
                          ? "success"
                          : r.status === "partially_resolved"
                            ? "info"
                            : "outline"
                      }
                    >
                      {r.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
