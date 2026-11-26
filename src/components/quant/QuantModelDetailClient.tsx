"use client";

import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { KaTeXBlock, KaTeXInline } from "@/components/quant/KaTeXBlock";
import {
  EvidenceBadge,
  QuantServiceOfflineBanner,
  QuantStatusBadge,
} from "@/components/quant/QuantBadges";
import { QuantModelChart } from "@/components/quant/QuantModelChart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { formatAsOf, formatCount, formatNumber } from "@/lib/format";
import type { QuantModelDetailPayload } from "@/lib/quant/store";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface QuantModelDetailClientProps {
  initialDetail: QuantModelDetailPayload;
  timezone: DisplayTimezone;
}

export function QuantModelDetailClient({ initialDetail, timezone }: QuantModelDetailClientProps) {
  const [detail, setDetail] = useState<QuantModelDetailPayload>(initialDetail);
  const [paramsState, setParamsState] = useState<Record<string, number>>(() => ({
    ...initialDetail.definition.defaultParams,
    ...(initialDetail.latestRun?.reproducibility.params
      ? Object.fromEntries(
          Object.entries(initialDetail.latestRun.reproducibility.params)
            .filter(([, v]) => typeof v === "number")
            .map(([k, v]) => [k, Number(v)])
        )
      : {}),
  }));
  const [running, setRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { definition, latestRun } = detail;

  const handleRunNow = async () => {
    setRunning(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/quant-lab/${definition.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ params: paramsState, seed: 42 }),
      });
      const json = (await res.json()) as {
        offline?: boolean;
        error?: string;
        detail?: QuantModelDetailPayload;
      };
      if (json.detail) {
        setDetail(json.detail);
      }
      if (!res.ok || json.offline) {
        setErrorMessage(json.error ?? "Failed to run model against quant service.");
      } else {
        setStatusMessage("Updated fit computed and cached locally in SQLite.");
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Network request failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleResetDefaults = () => {
    setParamsState({ ...definition.defaultParams });
  };

  const heroUnit = latestRun?.primary_metric_unit ?? "";
  const isTightHeroUnit =
    heroUnit === "%" || heroUnit === "×" || heroUnit === "σ" || heroUnit === "α";
  const heroValue =
    latestRun &&
    latestRun.primary_metric_value !== null &&
    latestRun.primary_metric_value !== undefined
      ? `${formatNumber(latestRun.primary_metric_value, {
          decimals:
            heroUnit === "of 3" ? 0 : Math.abs(latestRun.primary_metric_value) >= 10 ? 1 : 2,
        })}${heroUnit ? (isTightHeroUnit ? heroUnit : ` ${heroUnit}`) : ""}`
      : "Not run yet";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/quant-lab"
          className="text-primary inline-flex items-center gap-1.5 text-[14px] font-medium hover:underline"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          Back to Quant Lab Overview
        </Link>
        <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300">
          Model {definition.order} of 10 · {definition.family}
        </span>
      </div>

      <PageHeaderSummary
        title={definition.name}
        subtitle={`${definition.shortTag} · Experimental model isolated from headline Composite Crash Risk`}
        todaySummary={latestRun ? latestRun.headline_summary : definition.plainSummary}
        badges={
          <>
            <Badge variant="outline">{definition.family}</Badge>
            <Badge variant={detail.serviceOnline ? "success" : "warning"}>
              {detail.serviceOnline ? "Quant Service Online" : "Quant Service Offline"}
            </Badge>
            <Badge variant="outline">Mode: {detail.mode}</Badge>
          </>
        }
        actions={
          <button
            type="button"
            disabled={!detail.serviceOnline || !detail.availableInService || running}
            onClick={handleRunNow}
            data-testid="run-single-quant-btn"
            className="bg-primary text-primary-foreground inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {running ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {running ? "Running Fit..." : "Run now"}
          </button>
        }
      />

      <QuantServiceOfflineBanner online={detail.serviceOnline} error={detail.serviceError} />

      {detail.serviceOnline && !detail.availableInService ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[14px] text-amber-900 dark:text-amber-200">
          This model is registered in the frontend specification and awaiting Python backend
          activation.
        </div>
      ) : null}

      {statusMessage ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-[14px] text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-[14px] text-red-900 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Section 4 + Section 1: Current Output and Plain-English Rationale */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
              Current Output
            </div>
            <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
              {latestRun ? latestRun.primary_metric_label : "Latest Saved Reading"}
            </CardTitle>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {latestRun ? (
                <>
                  <QuantStatusBadge status={latestRun.status} />
                  <EvidenceBadge label={latestRun.evidence.label} />
                </>
              ) : (
                <span className="border-border bg-muted inline-flex items-center rounded-md border px-2.5 py-0.5 text-[13px] font-medium">
                  No saved fit yet
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-foreground text-[44px] leading-none font-semibold tracking-tight tabular-nums">
              {heroValue}
            </div>
            <p className="text-[14px] leading-relaxed text-slate-700 dark:text-slate-300">
              {latestRun ? latestRun.status_reason : definition.statusRuleText}
            </p>

            {latestRun && latestRun.secondary_stats.length > 0 ? (
              <div className="border-border/70 space-y-2 border-t pt-3">
                {latestRun.secondary_stats.map((st) => (
                  <div
                    key={st.label}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-[14px]"
                    title={st.hint ?? undefined}
                  >
                    <span className="min-w-0 text-slate-700 dark:text-slate-300">{st.label}</span>
                    <span className="text-foreground font-semibold tabular-nums">{st.value}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="border-border/70 space-y-1 border-t pt-3 text-[13px] text-slate-700 dark:text-slate-300">
              <div>
                Data as of: {latestRun ? formatAsOf(latestRun.as_of_date, timezone) : "Unavailable"}
              </div>
              <div>
                Last computed:{" "}
                {latestRun ? formatAsOf(latestRun.computed_at_utc, timezone) : "Never"}
              </div>
              <div>Next scheduled background run: {detail.nextScheduledRunHkt}</div>
            </div>
          </CardContent>
        </Card>

        {/* Section 1 & Section 3: Plain-English Summary, Assumptions, Limits */}
        <Card className="min-w-0 lg:col-span-7">
          <CardHeader className="pb-3">
            <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
              Plain-English Guide & Boundaries
            </div>
            <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
              What It Measures & Where It Fails
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="text-foreground max-w-[70ch] space-y-2.5 text-[15px] leading-[1.5] text-pretty">
              <p>{definition.plainSummary}</p>
              <p className="text-slate-700 dark:text-slate-300">{definition.whyCrashMatters}</p>
            </div>

            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
              <div className="border-border/80 bg-muted/30 rounded-lg border p-4">
                <div className="mb-2 text-[13px] font-semibold tracking-wider text-slate-700 uppercase dark:text-slate-200">
                  Model Assumptions
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-[14px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {definition.assumptions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4">
                <div className="mb-2 text-[13px] font-semibold tracking-wider text-amber-900 uppercase dark:text-amber-200">
                  Limits & Blind Spots
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-[14px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {definition.limits.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="border-border/70 rounded-lg border px-4 py-2.5 text-[14px] text-slate-700 dark:text-slate-300">
              <span className="text-foreground font-semibold">Trigger Rule: </span>
              {definition.statusRuleText}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Section 5: Historical Chart & Companion Visual */}
      {latestRun ? (
        <QuantModelChart
          modelId={definition.id}
          run={latestRun}
          crashBands={detail.crashBands}
          companionTitle={definition.companionTitle}
        />
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-[15px] text-slate-700 dark:text-slate-300">
            Click <strong>Run now</strong> above while the Python quant service is running to
            compute the historical chart, companion diagnostics, and walk-forward validation
            scorecard.
          </CardContent>
        </Card>
      )}

      {/* Section 6: Walk-Forward Predictive Evidence */}
      <Card>
        <CardHeader className="pb-3">
          <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Out-Of-Sample Causal Backtest (Refit Every 21 Trading Days)
          </div>
          <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
            Walk-Forward Evidence Against Core Baseline
          </CardTitle>
          {latestRun ? (
            <div className="mt-2">
              <EvidenceBadge label={latestRun.evidence.label} />
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {latestRun ? (
            <>
              <p className="max-w-[70ch] text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                {latestRun.evidence.rule_explanation}
              </p>

              <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
                {latestRun.evidence.metrics.map((m) => (
                  <div
                    key={m.horizon_label}
                    className="border-border/80 bg-muted/20 space-y-3 rounded-lg border p-4"
                  >
                    <div className="text-foreground text-[16px] font-semibold">
                      Target: {m.horizon_display}
                    </div>
                    <div className="space-y-2.5 text-[14px]">
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
                        <span className="min-w-0 text-slate-700 dark:text-slate-300">
                          Out-of-sample ROC AUC (90% CI)
                        </span>
                        <span className="font-semibold tabular-nums">
                          {m.auc !== null && m.auc !== undefined
                            ? `${m.auc.toFixed(3)} (${m.auc_ci_low?.toFixed(3) ?? "—"} to ${m.auc_ci_high?.toFixed(3) ?? "—"})`
                            : "Insufficient"}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
                        <span className="min-w-0 text-slate-700 dark:text-slate-300">
                          Core Baseline AUC / Difference
                        </span>
                        <span className="font-semibold tabular-nums">
                          {m.baseline_core_auc !== null && m.baseline_core_auc !== undefined
                            ? `${m.baseline_core_auc.toFixed(3)} (${m.delta_auc_vs_core !== null && m.delta_auc_vs_core !== undefined ? `${m.delta_auc_vs_core >= 0 ? "+" : ""}${m.delta_auc_vs_core.toFixed(3)}` : "—"})`
                            : "No paired Core window"}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
                        <span className="min-w-0 text-slate-700 dark:text-slate-300">
                          Brier Calibration Error
                        </span>
                        <span className="font-semibold tabular-nums">
                          {m.brier !== null && m.brier !== undefined ? m.brier.toFixed(3) : "N/A"}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
                        <span className="min-w-0 text-slate-700 dark:text-slate-300">
                          Two-Era Stability ({m.era1_label} vs {m.era2_label})
                        </span>
                        <span className="font-semibold tabular-nums">
                          {m.era1_auc?.toFixed(2) ?? "—"} vs {m.era2_auc?.toFixed(2) ?? "—"} (
                          {m.stability_passed ? "Stable" : "Unstable"})
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
                        <span className="min-w-0 text-slate-700 dark:text-slate-300">
                          Sample Depth
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatCount(m.sample_obs, "observation")} ·{" "}
                          {formatCount(m.episode_count, "independent episode")}
                        </span>
                      </div>
                    </div>
                    <p className="text-[13px] text-slate-700 dark:text-slate-300">{m.note}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-[14px] text-slate-700 dark:text-slate-300">
              Walk-forward validation metrics will appear once the first fit completes.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Mathematical Model with KaTeX Equations, Symbol Legend & Citation */}
      <Card>
        <CardHeader className="pb-3">
          <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Exact Mathematical Specification
          </div>
          <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
            Equations, Symbols & Peer-Reviewed Citation
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            {definition.equationsLatex.map((eq, idx) => (
              <KaTeXBlock
                key={`${definition.id}-eq-${idx}`}
                latex={eq}
                label={`Equation ${idx + 1}`}
              />
            ))}
          </div>

          <div className="border-border/80 rounded-lg border p-4">
            <div className="text-foreground mb-2.5 text-[14px] font-semibold">
              Symbol Definitions
            </div>
            <dl className="space-y-2 text-[14px]">
              {definition.symbolLegend.map((item) => (
                <div
                  key={item.symbol}
                  className="border-border/50 grid grid-cols-1 items-center gap-1 border-b pb-2 last:border-b-0 last:pb-0 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-4"
                >
                  <dt className="text-foreground overflow-x-auto text-[15px]">
                    <KaTeXInline latex={item.symbol} />
                  </dt>
                  <dd className="min-w-0 text-slate-800 dark:text-slate-200">{item.meaning}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="border-border/80 bg-muted/30 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]">
            <div className="flex items-start gap-2">
              <BookOpen className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-foreground font-semibold">{definition.citationTitle}</div>
                <div className="text-[13px] text-slate-700 dark:text-slate-300">
                  {definition.citationAuthors}
                </div>
              </div>
            </div>
            <a
              href={definition.citationUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
            >
              Read source paper
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </CardContent>
      </Card>

      {/* Section 7 + Section 8: Parameter Controls and Reproducibility Drawer */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
              Sensitivity Lab
            </div>
            <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
              Model Parameters & Manual Refresh
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {definition.paramControls.map((ctrl) => {
              const currentVal = paramsState[ctrl.key] ?? ctrl.defaultValue;
              return (
                <div
                  key={ctrl.key}
                  className="border-border/70 space-y-1.5 rounded-lg border p-3.5"
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                    <label
                      htmlFor={`param-${ctrl.key}`}
                      className="text-foreground min-w-0 text-[14px] font-semibold"
                    >
                      {ctrl.label}
                    </label>
                    <span className="text-primary text-[14px] font-semibold tabular-nums">
                      {currentVal} {ctrl.unit}
                    </span>
                  </div>
                  <input
                    id={`param-${ctrl.key}`}
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={currentVal}
                    onChange={(e) =>
                      setParamsState((prev) => ({
                        ...prev,
                        [ctrl.key]: Number(e.target.value),
                      }))
                    }
                    className="accent-primary w-full"
                  />
                  <p className="text-[13px] text-slate-700 dark:text-slate-300">{ctrl.helpText}</p>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={!detail.serviceOnline || !detail.availableInService || running}
                onClick={handleRunNow}
                className="bg-primary text-primary-foreground inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {running ? (
                  <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                {running ? "Running Fit..." : "Run with these settings"}
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="border-border text-foreground hover:bg-muted inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[14px] font-medium"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset defaults
              </button>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
              Reproducibility Record
            </div>
            <CardTitle className="mt-1 text-[18px] leading-[1.25] font-semibold">
              Audit Trail, Libraries & Execution Log
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {latestRun ? (
              <div className="space-y-2 text-[14px]">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <span className="text-slate-700 dark:text-slate-300">Data Window</span>
                  <span className="font-semibold tabular-nums">
                    {latestRun.reproducibility.data_window_start} to{" "}
                    {latestRun.reproducibility.data_window_end}
                  </span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <span className="text-slate-700 dark:text-slate-300">Aligned Input Rows</span>
                  <span className="font-semibold tabular-nums">
                    {formatCount(latestRun.reproducibility.sample_count, "observation")}
                  </span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <span className="text-slate-700 dark:text-slate-300">Deterministic Seed</span>
                  <span className="font-semibold tabular-nums">
                    {latestRun.reproducibility.seed}
                  </span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                  <span className="text-slate-700 dark:text-slate-300">Compute Runtime</span>
                  <span className="font-semibold tabular-nums">
                    {latestRun.reproducibility.execution_ms.toLocaleString("en-US")} ms
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[14px] text-slate-700 dark:text-slate-300">
                No run recorded yet for this model.
              </p>
            )}

            <DetailsToggle label="Pinned library versions and recent runs">
              {latestRun ? (
                <div className="space-y-3">
                  <div className="border-border/70 bg-muted/30 grid grid-cols-2 gap-2 rounded-lg border p-3 font-mono text-[12px]">
                    {Object.entries(latestRun.reproducibility.library_versions).map(
                      ([lib, ver]) => (
                        <div key={lib}>
                          {lib}=={ver}
                        </div>
                      )
                    )}
                  </div>
                  <div className="border-border/70 bg-muted/20 rounded-lg border p-3 font-mono text-[12px]">
                    params: {JSON.stringify(latestRun.reproducibility.params)}
                  </div>
                </div>
              ) : null}

              {detail.recentRuns.length > 0 ? (
                <div className="space-y-1.5 text-[13px]">
                  <div className="text-foreground font-semibold">Recent Cached Executions</div>
                  {detail.recentRuns.slice(0, 5).map((r, i) => (
                    <div
                      key={`${r.computedAtUtc}-${i}`}
                      className="border-border/50 grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b py-1 tabular-nums"
                    >
                      <span>{formatAsOf(r.computedAtUtc, timezone)}</span>
                      <span>
                        {r.status} · {r.evidenceLabel} · {r.durationMs} ms
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </DetailsToggle>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
