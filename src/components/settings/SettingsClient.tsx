"use client";

import * as React from "react";
import {
  CheckCircle2,
  Database,
  Download,
  FlaskConical,
  KeyRound,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { DetailsToggle } from "@/components/ui/DetailModeContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AlertChannelSettings } from "@/config/alerts";
import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";
import type { NewsEngineSettings } from "@/config/news";
import type { UserRiskProfile } from "@/config/opportunities";
import {
  BALANCED_WEIGHTS,
  WEIGHT_PRESETS,
  type CategoryWeights,
  type WeightPresetId,
} from "@/config/risk-weights";
import { formatNumber, formatPercent, formatRatio, formatScore } from "@/lib/format";
import type { ManualValuationInputs } from "@/lib/ingestion/store";
import type { QuantPromotionEvaluation } from "@/lib/quant/promotion";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import { summarizeSettingsPage } from "@/lib/summary/page-summaries";

export interface MaskedKeyStatusItem {
  envVar: string;
  label: string;
  configured: boolean;
  fallbackNote: string;
  requiredForCore: boolean;
  statusLabel: string;
}

interface BackupEntryView {
  filename: string;
  sizeBytes: number;
  modifiedUtc: string;
}

interface SettingsClientProps {
  initialWeights: CategoryWeights;
  initialRisk: RiskDashboardPayload;
  initialManual: ManualValuationInputs;
  initialNewsSettings: NewsEngineSettings;
  initialRiskProfile: UserRiskProfile;
  initialAlertSettings: AlertChannelSettings;
  initialBackups: BackupEntryView[];
  initialQuantPromotion?: QuantPromotionEvaluation | null;
  maskedKeyStatus: MaskedKeyStatusItem[];
  watchlistPreview: string[];
}

export function SettingsClient({
  initialWeights,
  initialRisk,
  initialManual,
  initialNewsSettings,
  initialRiskProfile,
  initialAlertSettings,
  initialBackups,
  initialQuantPromotion = null,
  maskedKeyStatus,
  watchlistPreview,
}: SettingsClientProps) {
  const [weights, setWeights] = React.useState<CategoryWeights>(initialWeights);
  const [newsSettings, setNewsSettings] = React.useState<NewsEngineSettings>(initialNewsSettings);
  const [riskProfile, setRiskProfile] = React.useState<UserRiskProfile>(initialRiskProfile);
  const [alertSettings, setAlertSettings] =
    React.useState<AlertChannelSettings>(initialAlertSettings);
  const [backups, setBackups] = React.useState<BackupEntryView[]>(initialBackups);
  const [keyTestResults, setKeyTestResults] = React.useState<
    Record<string, { ok: boolean; statusText: string }>
  >({});
  const [backupMessage, setBackupMessage] = React.useState<string | null>(null);
  const [busyBackup, setBusyBackup] = React.useState(false);
  const [watchlistDraft, setWatchlistDraft] = React.useState(
    initialRiskProfile.watchlistTickers.join(", ")
  );
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileMessage, setProfileMessage] = React.useState<string | null>(null);
  const [savingNews, setSavingNews] = React.useState(false);
  const [newsMessage, setNewsMessage] = React.useState<string | null>(null);
  const [risk, setRisk] = React.useState<RiskDashboardPayload>(initialRisk);
  const [savingWeights, setSavingWeights] = React.useState(false);
  const [weightMessage, setWeightMessage] = React.useState<string | null>(null);

  const [forwardPe, setForwardPe] = React.useState(
    initialManual.forwardPe ? String(initialManual.forwardPe) : ""
  );
  const [forwardPeAsOf, setForwardPeAsOf] = React.useState(
    initialManual.forwardPeAsOf ?? new Date().toISOString().slice(0, 10)
  );
  const [fedOddsNote, setFedOddsNote] = React.useState(initialManual.nextFedMoveOddsNote ?? "");
  const [savingManual, setSavingManual] = React.useState(false);
  const [manualMessage, setManualMessage] = React.useState<string | null>(null);
  const [quantPromo, setQuantPromo] = React.useState<QuantPromotionEvaluation | null>(
    initialQuantPromotion
  );
  const [savingQuantPromo, setSavingQuantPromo] = React.useState(false);
  const [quantPromoMessage, setQuantPromoMessage] = React.useState<string | null>(null);

  const totalWeight = RISK_CATEGORY_METAS.reduce((acc, m) => acc + (weights[m.id] ?? 0), 0);
  const isValidSum = Math.abs(totalWeight - 100) < 0.01;

  function updateWeight(id: RiskCategoryId, rawValue: string) {
    const num = Number(rawValue);
    if (!Number.isFinite(num)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(num * 10) / 10));
    setWeights((prev) => ({ ...prev, [id]: clamped }));
    setWeightMessage(null);
  }

  async function applyWeights(next: CategoryWeights, label?: string) {
    setSavingWeights(true);
    setWeightMessage(null);
    try {
      const res = await fetch("/api/settings/weights", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weights: next }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        weights?: CategoryWeights;
        risk?: RiskDashboardPayload;
      };
      if (!res.ok || !json.ok || !json.weights || !json.risk) {
        setWeightMessage(json.error ?? "Failed to update weights.");
        return;
      }
      setWeights(json.weights);
      setRisk(json.risk);
      setWeightMessage(
        `${label ?? "Custom weights"} saved. Composite risk score is now ${formatScore(json.risk.current.compositeScore)} out of 10 (${json.risk.current.band.name}).`
      );
    } finally {
      setSavingWeights(false);
    }
  }

  function handlePreset(presetId: WeightPresetId) {
    const preset = WEIGHT_PRESETS[presetId];
    setWeights({ ...preset.weights });
    void applyWeights(preset.weights, preset.label);
  }

  async function handleSaveManual(e: React.FormEvent) {
    e.preventDefault();
    setSavingManual(true);
    setManualMessage(null);
    try {
      const num = forwardPe.trim() ? Number(forwardPe.trim()) : null;
      const res = await fetch("/api/valuation/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          forwardPe: num,
          forwardPeAsOf: num ? forwardPeAsOf : null,
          nextFedMoveOddsNote: fedOddsNote.trim() || null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setManualMessage(json.error ?? "Could not save manual inputs.");
        return;
      }
      const riskRes = await fetch("/api/risk", { cache: "no-store" });
      if (riskRes.ok) {
        const updatedRisk = (await riskRes.json()) as RiskDashboardPayload;
        setRisk(updatedRisk);
      }
      setManualMessage("Manual valuation and policy inputs saved and risk score recomputed.");
    } finally {
      setSavingManual(false);
    }
  }

  const pageSummary = summarizeSettingsPage({
    totalWeight,
    riskCapitalUsd: riskProfile.riskCapitalUsd,
    optionsLevel: riskProfile.optionsPermissionLevel,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Settings & Model Controls"
        subtitle="Adjust risk pillar weights, update manual valuation and Federal Reserve notes, manage news rules, and verify server-side configuration."
        todaySummary={pageSummary}
      />

      {/* Category Weights Editor */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <SlidersHorizontal
                  className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
                  aria-hidden="true"
                />
                <span>Risk Pillar Weights Editor</span>
              </CardTitle>
              <CardDescription className="mt-1 text-sm">
                Live composite risk:{" "}
                <strong className="text-foreground tabular-nums">
                  {formatScore(risk.current.compositeScore)} out of 10
                </strong>{" "}
                ({risk.current.band.name}) · Saved locally in SQLite.
              </CardDescription>
            </div>

            <Badge variant={isValidSum ? "success" : "danger"} className="tabular-nums">
              Total weight: {formatPercent(totalWeight, { decimals: 1 })} (target 100%)
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Presets Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {(Object.keys(WEIGHT_PRESETS) as WeightPresetId[]).map((presetId) => (
              <Button
                key={presetId}
                type="button"
                variant="outline"
                size="sm"
                disabled={savingWeights}
                onClick={() => handlePreset(presetId)}
              >
                {WEIGHT_PRESETS[presetId].label}
              </Button>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={savingWeights}
              onClick={() => applyWeights(BALANCED_WEIGHTS, "Default weights reset")}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Defaults</span>
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {RISK_CATEGORY_METAS.map((meta) => {
              const val = weights[meta.id] ?? 0;
              return (
                <div key={meta.id} className="bg-muted/30 space-y-2.5 rounded-xl border p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <label htmlFor={`weight-${meta.id}`} className="text-sm font-medium">
                      {meta.label}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id={`weight-${meta.id}`}
                        aria-label={`${meta.label} weight percentage`}
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={val}
                        onChange={(e) => updateWeight(meta.id, e.target.value)}
                        className="h-9 w-20 text-right text-sm tabular-nums"
                      />
                      <span className="text-muted-foreground text-sm">%</span>
                    </div>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={1}
                    value={Math.min(50, val)}
                    onChange={(e) => updateWeight(meta.id, e.target.value)}
                    aria-label={`${meta.label} weight slider`}
                    className="accent-primary w-full"
                  />

                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {meta.description}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="text-sm">
              {weightMessage ? (
                <span className="font-medium text-emerald-700 dark:text-emerald-300">
                  {weightMessage}
                </span>
              ) : !isValidSum ? (
                <span className="font-medium text-red-700 dark:text-red-300">
                  Weights must total exactly 100% (currently{" "}
                  {formatPercent(totalWeight, { decimals: 1 })}).
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Ready to save and recompute composite risk score.
                </span>
              )}
            </div>

            <Button
              type="button"
              disabled={!isValidSum || savingWeights}
              onClick={() => void applyWeights(weights)}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingWeights ? "Saving & scoring..." : "Save custom weights"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Manual Inputs & Masked API Keys */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card id="manual-valuation">
          <CardHeader>
            <CardTitle className="text-lg">Manual Valuation &amp; Federal Reserve Inputs</CardTitle>
            <CardDescription className="text-sm leading-relaxed">
              Enter your latest S&amp;P 500 forward P/E estimate each month so the equity risk
              premium does not have to fall back to trailing SPY earnings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveManual} className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="settings-forward-pe" className="mb-1.5 block font-medium">
                    Forward P/E ratio (optional)
                  </label>
                  <Input
                    id="settings-forward-pe"
                    type="number"
                    step="0.1"
                    min="5"
                    max="80"
                    placeholder="e.g. 22.1 (blank uses trailing SPY proxy)"
                    value={forwardPe}
                    onChange={(e) => setForwardPe(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="settings-forward-date" className="mb-1.5 block font-medium">
                    As-of date
                  </label>
                  <Input
                    id="settings-forward-date"
                    type="date"
                    value={forwardPeAsOf}
                    onChange={(e) => setForwardPeAsOf(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="settings-fed-odds" className="mb-1.5 block font-medium">
                  Market-implied odds of next Federal Reserve move (optional note)
                </label>
                <Input
                  id="settings-fed-odds"
                  type="text"
                  maxLength={240}
                  placeholder="e.g. 68% hold / 32% −25 bps cut at next FOMC (CME FedWatch)"
                  value={fedOddsNote}
                  onChange={(e) => setFedOddsNote(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="submit" disabled={savingManual}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingManual ? "Saving..." : "Save manual inputs"}</span>
                </Button>
                {manualMessage ? (
                  <span className="font-medium text-emerald-700 dark:text-emerald-300">
                    {manualMessage}
                  </span>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <KeyRound
                className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                aria-hidden="true"
              />
              <span>Server API Keys &amp; Security Status</span>
            </CardTitle>
            <CardDescription className="text-sm leading-relaxed">
              Keys live only in server-side <code className="bg-muted px-1">.env.local</code> and
              are never sent to your browser.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {maskedKeyStatus.map((item) => (
              <div
                key={item.envVar}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5"
              >
                <div>
                  <div className="font-mono text-xs font-semibold">{item.envVar}</div>
                  <div className="text-muted-foreground text-xs">
                    {item.label} · {item.fallbackNote}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {item.configured ? (
                    <Badge variant="success" className="gap-1">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Configured (masked)</span>
                    </Badge>
                  ) : (
                    <Badge variant={item.requiredForCore ? "warning" : "info"} className="gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{item.statusLabel}</span>
                    </Badge>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Test ${item.envVar}`}
                    onClick={async () => {
                      const res = await fetch("/api/admin/backup", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "test_credential", envVar: item.envVar }),
                      });
                      const json = (await res.json()) as { ok?: boolean; statusText?: string };
                      setKeyTestResults((prev) => ({
                        ...prev,
                        [item.envVar]: {
                          ok: Boolean(json.ok),
                          statusText: json.statusText ?? "Checked",
                        },
                      }));
                    }}
                  >
                    Test
                  </Button>
                </div>
                {keyTestResults[item.envVar] ? (
                  <div
                    className={`w-full text-xs font-medium ${
                      keyTestResults[item.envVar]!.ok
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    Result: {keyTestResults[item.envVar]!.statusText}
                  </div>
                ) : null}
              </div>
            ))}

            <div className="border-t pt-3">
              <div className="text-muted-foreground mb-2 text-xs font-medium">
                Active watchlist ticker symbols
              </div>
              <div className="flex flex-wrap gap-1.5">
                {watchlistPreview.map((sym) => (
                  <Badge key={sym} variant="default" className="font-mono">
                    {sym}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* News Classifier, Source Toggles & Editable Source Weights */}
      <Card data-testid="news-settings-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <SlidersHorizontal className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
            <span>News Intelligence, Classifier &amp; Source Weights</span>
          </CardTitle>
          <CardDescription className="prose-measure text-sm leading-relaxed">
            Configure preferred language model, daily batch call limit, active news feeds, and
            source credibility multipliers.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="news-llm-provider" className="mb-1.5 block font-medium">
                Preferred language model
              </label>
              <select
                id="news-llm-provider"
                value={newsSettings.llmProvider}
                onChange={(e) =>
                  setNewsSettings((prev) => ({
                    ...prev,
                    llmProvider: e.target.value === "anthropic" ? "anthropic" : "gemini",
                  }))
                }
                className="bg-background h-10 w-full rounded-md border px-3 text-sm"
              >
                <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
                <option value="anthropic">Anthropic Claude (claude-3-5-haiku)</option>
              </select>
            </div>

            <div>
              <label htmlFor="news-daily-budget" className="mb-1.5 block font-medium">
                Daily call budget
              </label>
              <Input
                id="news-daily-budget"
                type="number"
                min={0}
                max={500}
                value={newsSettings.dailyCallBudget}
                onChange={(e) =>
                  setNewsSettings((prev) => ({
                    ...prev,
                    dailyCallBudget: Math.max(0, Math.min(500, Number(e.target.value) || 0)),
                  }))
                }
                className="tabular-nums"
              />
            </div>

            <div className="flex items-end">
              <label className="bg-muted/30 flex h-10 w-full cursor-pointer items-center justify-between rounded-md border px-3.5">
                <span className="font-medium">Include news adjustment (±0.75 cap)</span>
                <input
                  type="checkbox"
                  checked={newsSettings.overlayEnabled}
                  onChange={(e) =>
                    setNewsSettings((prev) => ({ ...prev, overlayEnabled: e.target.checked }))
                  }
                />
              </label>
            </div>
          </div>

          <DetailsToggle label="News source toggles and credibility weights">
            <div className="space-y-5 pt-1">
              <div>
                <div className="mb-2 font-medium">Enabled news feeds</div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {(
                    [
                      ["fed_rss", "Federal Reserve feeds"],
                      ["bls_bea_rss", "BLS & BEA releases"],
                      ["sec_edgar", "SEC EDGAR 8-K filings"],
                      ["google_news", "Google News queries"],
                      ["yahoo_rss", "Yahoo Finance ticker news"],
                      ["gdelt", "GDELT global news API"],
                      ["finnhub", "Finnhub news (key optional)"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="bg-muted/25 flex cursor-pointer items-center justify-between rounded border px-3 py-2 text-sm"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={newsSettings.sourceToggles[key]}
                        onChange={(e) =>
                          setNewsSettings((prev) => ({
                            ...prev,
                            sourceToggles: {
                              ...prev.sourceToggles,
                              [key]: e.target.checked,
                            },
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 font-medium">
                  Source credibility weights (0.0× to 3.0× multiplier)
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {Object.entries(newsSettings.sourceWeights).map(([src, weightVal]) => (
                    <div
                      key={src}
                      className="bg-muted/25 flex items-center justify-between gap-2 rounded border px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium">
                        {src} ({formatRatio(weightVal, { decimals: 2 })})
                      </span>
                      <Input
                        type="number"
                        step={0.05}
                        min={0}
                        max={3}
                        value={weightVal}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (!Number.isFinite(n)) return;
                          setNewsSettings((prev) => ({
                            ...prev,
                            sourceWeights: {
                              ...prev.sourceWeights,
                              [src]: Math.max(0, Math.min(3, Math.round(n * 100) / 100)),
                            },
                          }));
                        }}
                        className="h-8 w-16 text-right text-sm tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </DetailsToggle>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              disabled={savingNews}
              onClick={async () => {
                setSavingNews(true);
                setNewsMessage(null);
                try {
                  const res = await fetch("/api/settings/news", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(newsSettings),
                  });
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  const json = (await res.json()) as {
                    settings: NewsEngineSettings;
                    risk: RiskDashboardPayload;
                  };
                  setNewsSettings(json.settings);
                  setRisk(json.risk);
                  setNewsMessage("News settings and source weights saved.");
                } catch (err) {
                  setNewsMessage(err instanceof Error ? err.message : "Failed to save.");
                } finally {
                  setSavingNews(false);
                }
              }}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingNews ? "Saving..." : "Save news settings"}</span>
            </Button>
            {newsMessage ? (
              <span className="font-medium text-emerald-700 dark:text-emerald-300">
                {newsMessage}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card id="risk-profile-settings">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck
              className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300"
              aria-hidden="true"
            />
            <span>Portfolio Risk Profile, Options Tier &amp; Watchlist</span>
          </CardTitle>
          <CardDescription className="prose-measure text-sm leading-relaxed">
            Sizes stock and option trades strictly against your designated market risk capital and
            gates Level 2 options (cash-secured puts and credit spreads).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Total portfolio size (USD)</span>
              <Input
                type="number"
                min={100}
                step={1000}
                aria-label="Total Portfolio Size"
                value={riskProfile.portfolioSizeUsd}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    portfolioSizeUsd: Math.max(100, Number(e.target.value) || 0),
                  }))
                }
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Market risk capital (USD)</span>
              <Input
                type="number"
                min={100}
                step={1000}
                aria-label="Market Risk Capital"
                value={riskProfile.riskCapitalUsd}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    riskCapitalUsd: Math.max(100, Number(e.target.value) || 0),
                  }))
                }
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Maximum loss per trade (%)</span>
              <Input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                aria-label="Max Loss Per Trade"
                value={riskProfile.maxLossPerTradePct}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    maxLossPerTradePct: Math.max(0.1, Math.min(10, Number(e.target.value) || 1)),
                  }))
                }
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Annual hedge budget cap (%)</span>
              <Input
                type="number"
                min={0.25}
                max={10}
                step={0.25}
                aria-label="Hedge Budget Cap"
                value={riskProfile.hedgeBudgetPct}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    hedgeBudgetPct: Math.max(0.25, Math.min(10, Number(e.target.value) || 1.5)),
                  }))
                }
                className="tabular-nums"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-muted-foreground font-medium">
              Protected reserve cash note (excluded from market risk capital)
            </span>
            <Input
              aria-label="Reserved Cash Note"
              value={riskProfile.reservedCashNote}
              onChange={(e) =>
                setRiskProfile((prev) => ({ ...prev, reservedCashNote: e.target.value }))
              }
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Experience level</span>
              <select
                aria-label="Experience Level"
                value={riskProfile.experienceLevel}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    experienceLevel: e.target.value as UserRiskProfile["experienceLevel"],
                  }))
                }
                className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-muted-foreground font-medium">Options permission level</span>
              <select
                aria-label="Options Permission Tier"
                value={riskProfile.optionsPermissionLevel}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    optionsPermissionLevel: Number(e.target.value) === 2 ? 2 : 1,
                  }))
                }
                className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
              >
                <option value={1}>
                  Level 1 (Debit spreads, long options, protective puts, collars)
                </option>
                <option value={2}>
                  Level 2 (Adds cash-secured puts &amp; defined credit spreads)
                </option>
              </select>
            </label>
            <label className="bg-muted/25 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={riskProfile.optionsLevel2Confirmed}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    optionsLevel2Confirmed: e.target.checked,
                  }))
                }
              />
              <span>Confirm cash-secured and credit-spread rules (Level 2 unlock)</span>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-muted-foreground font-medium">
              Priority screener watchlist tickers (comma-separated)
            </span>
            <Input
              aria-label="Opportunity Watchlist Tickers"
              value={watchlistDraft}
              onChange={(e) => setWatchlistDraft(e.target.value.toUpperCase())}
              className="font-mono uppercase"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              disabled={savingProfile}
              onClick={async () => {
                setSavingProfile(true);
                setProfileMessage(null);
                try {
                  const tickers = watchlistDraft
                    .split(",")
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean);
                  const res = await fetch("/api/settings/profile", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      ...riskProfile,
                      watchlistTickers: tickers.length > 0 ? tickers : riskProfile.watchlistTickers,
                    }),
                  });
                  const json = (await res.json()) as {
                    profile?: UserRiskProfile;
                    effectiveOptionsPermissionLevel?: 1 | 2;
                    error?: string;
                  };
                  if (!res.ok || !json.profile) {
                    throw new Error(json.error ?? `HTTP ${res.status}`);
                  }
                  setRiskProfile(json.profile);
                  setWatchlistDraft(json.profile.watchlistTickers.join(", "));
                  setProfileMessage(
                    `Risk profile saved (effective options tier: Level ${json.effectiveOptionsPermissionLevel}).`
                  );
                } catch (err) {
                  setProfileMessage(
                    err instanceof Error ? err.message : "Failed to save risk profile."
                  );
                } finally {
                  setSavingProfile(false);
                }
              }}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingProfile ? "Saving..." : "Save Risk Profile & Watchlist"}</span>
            </Button>
            {profileMessage ? (
              <span
                data-testid="risk-profile-saved-msg"
                className="font-medium text-emerald-700 dark:text-emerald-300"
              >
                {profileMessage}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Experimental Quant Lab Promotion Controls (SPEC 2.22) */}
      {quantPromo ? (
        <Card id="quant-promotion-settings" data-testid="quant-promotion-settings-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FlaskConical className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Experimental Quant Signal Promotion</span>
            </CardTitle>
            <CardDescription className="prose-measure text-sm leading-relaxed">
              Experimental Quant Lab models never alter your headline Crash Risk score unless all
              three mathematical checks pass (walk-forward AUC lower bound above 0.55, Brier
              improvement of at least 0.01 over Core alone, and positive stability across two eras)
              and you explicitly enable promotion here. Total composite adjustment is capped at
              ±0.50 points.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="bg-muted/25 flex flex-wrap items-center justify-between gap-4 rounded-lg border px-4 py-3">
              <div>
                <div className="font-semibold">Allow validated quant signals</div>
                <div className="text-muted-foreground text-xs">
                  {quantPromo.eligibleModelIds.length > 0
                    ? `${quantPromo.eligibleModelIds.length} model(s) currently meet all three validation gates.`
                    : "Zero Quant Lab models currently pass all three validation gates (headline score stays isolated at 0.00 points)."}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={quantPromo.allowValidatedQuantSignals}
                aria-label="Allow validated quant signals"
                data-testid="allow-quant-signals-toggle"
                disabled={savingQuantPromo}
                onClick={async () => {
                  const next = !quantPromo.allowValidatedQuantSignals;
                  setSavingQuantPromo(true);
                  setQuantPromoMessage(null);
                  try {
                    const res = await fetch("/api/settings/quant", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ allowValidatedQuantSignals: next }),
                    });
                    const json = (await res.json()) as {
                      evaluation?: QuantPromotionEvaluation;
                      risk?: RiskDashboardPayload;
                      error?: string;
                    };
                    if (!res.ok || !json.evaluation) {
                      setQuantPromoMessage(json.error ?? "Failed to update promotion setting.");
                    } else {
                      setQuantPromo(json.evaluation);
                      if (json.risk) setRisk(json.risk);
                      setQuantPromoMessage(
                        next
                          ? json.evaluation.activePromotedModelIds.length > 0
                            ? `Saved: promoted ${json.evaluation.activePromotedModelIds.length} validated model(s) (${json.evaluation.appliedAdjPts >= 0 ? "+" : ""}${json.evaluation.appliedAdjPts.toFixed(2)} points applied) and logged decision.`
                            : "Saved toggle ON and logged decision. Composite score stays unchanged until a model passes all three gates."
                          : "Saved toggle OFF and logged decision: Quant Lab signals remain strictly isolated."
                      );
                    }
                  } finally {
                    setSavingQuantPromo(false);
                  }
                }}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                  quantPromo.allowValidatedQuantSignals
                    ? "border-emerald-600/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${quantPromo.allowValidatedQuantSignals ? "bg-emerald-500" : "bg-muted-foreground"}`}
                />
                <span>{quantPromo.allowValidatedQuantSignals ? "Enabled" : "Off (Isolated)"}</span>
              </button>
            </div>

            {quantPromoMessage ? (
              <div className="font-medium text-emerald-700 dark:text-emerald-300">
                {quantPromoMessage}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Backups, Data Retention, Export/Import & Hosting Comparison */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card id="backup-export-settings">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Database
                className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
                aria-hidden="true"
              />
              <span>SQLite Backups, Retention &amp; Export</span>
            </CardTitle>
            <CardDescription className="text-sm leading-relaxed">
              Nightly backup runs automatically at 04:15 Hong Kong Time. Export or restore settings,
              holdings, calendar catalysts, and journal predictions (keys excluded).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-muted-foreground font-medium">
                  Raw cache retention (days)
                </span>
                <Input
                  type="number"
                  min={7}
                  max={730}
                  value={alertSettings.retentionDays}
                  onChange={(e) =>
                    setAlertSettings((p) => ({
                      ...p,
                      retentionDays: Number(e.target.value) || 180,
                    }))
                  }
                  className="tabular-nums"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-muted-foreground font-medium">Nightly backups to keep</span>
                <Input
                  type="number"
                  min={3}
                  max={90}
                  value={alertSettings.backupKeepCount}
                  onChange={(e) =>
                    setAlertSettings((p) => ({
                      ...p,
                      backupKeepCount: Number(e.target.value) || 14,
                    }))
                  }
                  className="tabular-nums"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyBackup}
                onClick={async () => {
                  setBusyBackup(true);
                  setBackupMessage(null);
                  try {
                    await fetch("/api/alerts", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ settings: alertSettings }),
                    });
                    const res = await fetch("/api/admin/backup", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "backup" }),
                    });
                    const json = (await res.json()) as {
                      result?: { backupFile: string; sizeBytes: number };
                      backups?: BackupEntryView[];
                      error?: string;
                    };
                    if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
                    if (json.backups) setBackups(json.backups);
                    setBackupMessage(
                      `Backup created (${json.result?.backupFile ?? "ok"}, ${formatNumber(Math.round((json.result?.sizeBytes ?? 0) / 1024), { decimals: 0 })} KB) and retention policy saved.`
                    );
                  } catch (err) {
                    setBackupMessage(err instanceof Error ? err.message : "Backup failed");
                  } finally {
                    setBusyBackup(false);
                  }
                }}
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run backup now</span>
              </Button>
              <a href="/api/admin/backup?export=json" download="crash-risk-export.json">
                <Button type="button" size="sm" variant="secondary">
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export JSON</span>
                </Button>
              </a>
              <a href="/api/admin/backup?export=csv" download="crash-risk-export.csv">
                <Button type="button" size="sm" variant="secondary">
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export CSV</span>
                </Button>
              </a>
              <label className="border-input bg-background hover:bg-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Import JSON</span>
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const data = JSON.parse(await file.text()) as unknown;
                      const res = await fetch("/api/admin/backup", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "import", data }),
                      });
                      const json = (await res.json()) as {
                        imported?: { holdingsRestored: number; settingsRestored: number };
                        error?: string;
                      };
                      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
                      setBackupMessage(
                        `Imported ${json.imported?.settingsRestored ?? 0} settings and ${json.imported?.holdingsRestored ?? 0} holdings.`
                      );
                    } catch (err) {
                      setBackupMessage(err instanceof Error ? err.message : "Import failed");
                    }
                  }}
                />
              </label>
            </div>

            {backupMessage ? (
              <div className="font-medium text-emerald-700 dark:text-emerald-300">
                {backupMessage}
              </div>
            ) : null}

            <div className="bg-muted/20 rounded-lg border p-3 text-xs">
              <div className="text-foreground font-semibold">
                Recent snapshots ({backups.length})
              </div>
              {backups.length === 0 ? (
                <div className="text-muted-foreground mt-1">
                  No manual or nightly backups written yet. Click &ldquo;Run backup now&rdquo;.
                </div>
              ) : (
                <ul className="text-muted-foreground mt-1.5 space-y-1 font-mono tabular-nums">
                  {backups.slice(0, 4).map((b) => (
                    <li key={b.filename}>
                      {b.filename} ({formatNumber(Math.round(b.sizeBytes / 1024), { decimals: 0 })}{" "}
                      KB)
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <Card id="hosting-comparison">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Server
                className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300"
                aria-hidden="true"
              />
              <span>Always-On Hosting Options &amp; Trade-Offs</span>
            </CardTitle>
            <CardDescription className="text-sm leading-relaxed">
              Deployment options for continuous ingestion, persistent SQLite storage, and automated
              alerts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="bg-muted/25 rounded-lg border p-3.5">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>1. Railway (Recommended)</span>
                <Badge variant="success">Best fit</Badge>
              </div>
              <p className="text-muted-foreground prose-measure mt-1.5 leading-relaxed">
                Free tier sleeps after idle periods; <strong>Hobby \$5 per month</strong> stays
                always-on with a persistent disk volume so built-in{" "}
                <code className="bg-muted px-1">node-cron</code> briefings run unmodified.
              </p>
            </div>
            <DetailsToggle label="Alternative hosting options (Render and Vercel split)">
              <div className="space-y-3 pt-1">
                <div className="bg-muted/25 rounded-lg border p-3.5">
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>2. Render</span>
                    <Badge variant="outline">Alternative</Badge>
                  </div>
                  <p className="text-muted-foreground mt-1.5 leading-relaxed">
                    Free tier spins down when idle.{" "}
                    <strong>Starter (\$7 per month plus disk)</strong> keeps Next.js and SQLite
                    continuously live without code changes.
                  </p>
                </div>
                <div className="bg-muted/25 rounded-lg border p-3.5">
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>3. Vercel Hobby plus external cron and database</span>
                    <Badge variant="outline">Serverless split</Badge>
                  </div>
                  <p className="text-muted-foreground mt-1.5 leading-relaxed">
                    Free serverless web hosting, but lacks persistent disk for SQLite or
                    long-running <code className="bg-muted px-1">node-cron</code> schedules.
                  </p>
                </div>
              </div>
            </DetailsToggle>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
