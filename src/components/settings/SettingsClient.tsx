"use client";

import * as React from "react";
import {
  CheckCircle2,
  Database,
  Download,
  KeyRound,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import type { AlertChannelSettings } from "@/config/alerts";
import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";
import type { NewsEngineSettings } from "@/config/news";
import type { UserRiskProfile } from "@/config/opportunities";
import type { ManualValuationInputs } from "@/lib/ingestion/store";
import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import {
  BALANCED_WEIGHTS,
  WEIGHT_PRESETS,
  type CategoryWeights,
  type WeightPresetId,
} from "@/config/risk-weights";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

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
        `${label ?? "Custom weights"} saved. Composite Risk Score is now ${json.risk.current.compositeScore.toFixed(2)} / 10 (${json.risk.current.band.name}).`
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
      setManualMessage("Manual Valuation & Fed Odds saved and risk score recomputed.");
    } finally {
      setSavingManual(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings &amp; Model Controls</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Adjust risk category weights (must total 100), edit manual valuation/policy inputs, and
          inspect server-side API key status.
        </p>
      </div>

      {/* Category Weights Editor */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span>Category Weights Editor</span>
              </CardTitle>
              <CardDescription className="mt-1">
                Live score:{" "}
                <strong className="text-foreground font-mono tabular-nums">
                  {risk.current.compositeScore.toFixed(2)} / 10
                </strong>{" "}
                ({risk.current.band.name} Risk) · Changes persist locally in SQLite.
              </CardDescription>
            </div>

            <Badge variant={isValidSum ? "success" : "danger"}>
              Total: {totalWeight.toFixed(1).replace(/\.0$/, "")} / 100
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

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {RISK_CATEGORY_METAS.map((meta) => {
              const val = weights[meta.id] ?? 0;
              return (
                <div key={meta.id} className="bg-muted/30 space-y-2 rounded-xl border p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`weight-${meta.id}`} className="text-sm font-medium">
                      {meta.label}
                    </label>
                    <div className="flex items-center gap-1">
                      <Input
                        id={`weight-${meta.id}`}
                        aria-label={`${meta.label} weight percentage`}
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={val}
                        onChange={(e) => updateWeight(meta.id, e.target.value)}
                        className="h-8 w-20 text-right font-mono tabular-nums"
                      />
                      <span className="text-muted-foreground text-xs">%</span>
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
                    className="w-full accent-sky-500"
                  />

                  <p className="text-muted-foreground text-[11px] leading-snug">
                    {meta.description}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="text-xs">
              {weightMessage ? (
                <span className="font-medium text-emerald-700 dark:text-emerald-300">
                  {weightMessage}
                </span>
              ) : !isValidSum ? (
                <span className="font-medium text-red-600 dark:text-red-400">
                  Weights must total exactly 100 (currently {totalWeight.toFixed(1)}).
                </span>
              ) : (
                <span className="text-muted-foreground">
                  Ready to save and recompute composite score.
                </span>
              )}
            </div>

            <Button
              type="button"
              disabled={!isValidSum || savingWeights}
              onClick={() => void applyWeights(weights)}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingWeights ? "Saving & Scoring..." : "Save Custom Weights"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Manual Inputs & Masked API Keys */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Manual Valuation &amp; Fed Policy Inputs</CardTitle>
            <CardDescription>
              Used when free data feeds do not publish forward estimates or Fed implied odds.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveManual} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="settings-forward-pe" className="mb-1 block text-xs font-medium">
                    Forward P/E (Optional)
                  </label>
                  <Input
                    id="settings-forward-pe"
                    type="number"
                    step="0.1"
                    min="5"
                    max="80"
                    placeholder="e.g. 22.1 (blank uses SPY P/E proxy)"
                    value={forwardPe}
                    onChange={(e) => setForwardPe(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="settings-forward-date" className="mb-1 block text-xs font-medium">
                    As-Of Date
                  </label>
                  <Input
                    id="settings-forward-date"
                    type="date"
                    value={forwardPeAsOf}
                    onChange={(e) => setForwardPeAsOf(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="settings-fed-odds" className="mb-1 block text-xs font-medium">
                  Market-Implied Odds of Next Fed Move (Manual Note)
                </label>
                <Input
                  id="settings-fed-odds"
                  type="text"
                  maxLength={240}
                  placeholder="e.g. 68% hold / 32% -25bps cut at next FOMC (CME FedWatch)"
                  value={fedOddsNote}
                  onChange={(e) => setFedOddsNote(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button type="submit" disabled={savingManual}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingManual ? "Saving..." : "Save Manual Inputs"}</span>
                </Button>
                {manualMessage ? (
                  <span className="text-xs text-emerald-700 dark:text-emerald-300">
                    {manualMessage}
                  </span>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <span>Server API Keys &amp; Security Status</span>
            </CardTitle>
            <CardDescription>
              Keys are stored exclusively in server-side{" "}
              <code className="bg-muted px-1">.env.local</code> and never transmitted to the
              browser.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {maskedKeyStatus.map((item) => (
              <div
                key={item.envVar}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
              >
                <div>
                  <div className="font-mono font-medium">{item.envVar}</div>
                  <div className="text-muted-foreground text-[11px]">
                    {item.label} · {item.fallbackNote}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {item.configured ? (
                    <Badge variant="success">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      <span>Configured (Masked)</span>
                    </Badge>
                  ) : (
                    <Badge variant={item.requiredForCore ? "warning" : "info"}>
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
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
                    className={`w-full font-mono text-[11px] ${
                      keyTestResults[item.envVar]!.ok
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    Result: {keyTestResults[item.envVar]!.statusText}
                  </div>
                ) : null}
              </div>
            ))}

            <div className="border-t pt-2">
              <div className="text-muted-foreground mb-1.5 text-[11px] font-medium">
                Active Watchlist Symbols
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

      {/* Phase 5: News Classifier, Source Toggles & Editable Source Weights */}
      <Card data-testid="news-settings-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SlidersHorizontal className="text-primary h-4 w-4" aria-hidden="true" />
            <span>News Intelligence, AI Classifier &amp; Source Weights</span>
          </CardTitle>
          <CardDescription>
            Choose Gemini or Anthropic (falls back automatically to keyword lexicon when
            unconfigured), daily LLM batch call budget, source toggles, and credibility multipliers.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="news-llm-provider" className="mb-1 block font-medium">
                Preferred LLM Provider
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
                className="bg-background h-9 w-full rounded-md border px-2.5 text-xs"
              >
                <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
                <option value="anthropic">Anthropic Claude (claude-3-5-haiku)</option>
              </select>
            </div>

            <div>
              <label htmlFor="news-daily-budget" className="mb-1 block font-medium">
                Daily LLM Call Budget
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
              />
            </div>

            <div className="flex items-end">
              <label className="bg-muted/30 flex h-9 w-full cursor-pointer items-center justify-between rounded-md border px-3">
                <span className="font-medium">Apply News Overlay (±0.75 cap)</span>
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

          <div>
            <div className="mb-1.5 font-medium">Enabled News Sources</div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {(
                [
                  ["fed_rss", "Federal Reserve RSS"],
                  ["bls_bea_rss", "BLS & BEA Official RSS"],
                  ["sec_edgar", "SEC EDGAR 8-K"],
                  ["google_news", "Google News Queries"],
                  ["yahoo_rss", "Yahoo Finance Ticker RSS"],
                  ["gdelt", "GDELT DOC API"],
                  ["finnhub", "Finnhub News (Keyed)"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="bg-muted/25 flex cursor-pointer items-center justify-between rounded border px-2.5 py-1.5"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={newsSettings.sourceToggles[key]}
                    onChange={(e) =>
                      setNewsSettings((prev) => ({
                        ...prev,
                        sourceToggles: { ...prev.sourceToggles, [key]: e.target.checked },
                      }))
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 font-medium">Source Credibility Weights (0.0x – 3.0x)</div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {Object.entries(newsSettings.sourceWeights).map(([src, weightVal]) => (
                <div
                  key={src}
                  className="bg-muted/25 flex items-center justify-between gap-2 rounded border px-2.5 py-1.5"
                >
                  <span className="truncate font-medium">{src}</span>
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
                    className="h-7 w-16 text-right font-mono text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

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
                  setNewsMessage("News settings & source weights saved.");
                } catch (err) {
                  setNewsMessage(err instanceof Error ? err.message : "Failed to save.");
                } finally {
                  setSavingNews(false);
                }
              }}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingNews ? "Saving..." : "Save News Settings"}</span>
            </Button>
            {newsMessage ? (
              <span className="text-emerald-700 dark:text-emerald-300">{newsMessage}</span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card id="risk-profile-settings">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            <span>Portfolio Risk Profile, Options Tier & Watchlist</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Sizes stock/option positions cleanly against risk capital only (separate from
            tuition/rent/emergency cash) and gates Level 2 options (cash-secured puts & credit
            spreads).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Total Portfolio Size ($)</span>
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
                className="font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Market Risk Capital ($)</span>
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
                className="font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Max Loss / Trade (%)</span>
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
                className="font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Hedge Budget Cap (%)</span>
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
                className="font-mono"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-muted-foreground font-medium">
              Protected Reserve Cash Note (tuition, rent, emergency fund excluded from risk capital)
            </span>
            <Input
              aria-label="Reserved Cash Note"
              value={riskProfile.reservedCashNote}
              onChange={(e) =>
                setRiskProfile((prev) => ({ ...prev, reservedCashNote: e.target.value }))
              }
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Experience Level</span>
              <select
                aria-label="Experience Level"
                value={riskProfile.experienceLevel}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    experienceLevel: e.target.value as UserRiskProfile["experienceLevel"],
                  }))
                }
                className="border-input bg-background h-10 w-full rounded-md border px-3 text-xs"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted-foreground font-medium">Options Permission Tier</span>
              <select
                aria-label="Options Permission Tier"
                value={riskProfile.optionsPermissionLevel}
                onChange={(e) =>
                  setRiskProfile((prev) => ({
                    ...prev,
                    optionsPermissionLevel: Number(e.target.value) === 2 ? 2 : 1,
                  }))
                }
                className="border-input bg-background h-10 w-full rounded-md border px-3 text-xs"
              >
                <option value={1}>
                  Level 1 (Debit spreads, long options, protective puts, collars)
                </option>
                <option value={2}>Level 2 (Adds cash-secured puts & defined credit spreads)</option>
              </select>
            </label>
            <label className="bg-muted/25 flex items-center gap-2 rounded-lg border px-3 py-2">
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
              <span>Confirm cash-secured / credit-spread risk (Level 2 unlock)</span>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-muted-foreground font-medium">
              Priority Screener Watchlist Tickers (comma-separated)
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
                className="text-emerald-700 dark:text-emerald-300"
              >
                {profileMessage}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Phase 7: Backups, Data Retention, Export/Import & Hosting Comparison */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card id="backup-export-settings">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>SQLite Backups, Retention &amp; Data Export / Import</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Automated nightly backup runs at 04:15 HKT. Export or restore settings, holdings,
              calendar catalysts, and journal predictions cleanly (keys excluded).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-muted-foreground font-medium">
                  Raw Cache Retention (Days)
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
                  className="font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground font-medium">Nightly Backups to Keep</span>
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
                  className="font-mono"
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
                      `Backup created (${json.result?.backupFile ?? "ok"}, ${Math.round((json.result?.sizeBytes ?? 0) / 1024)} KB) & retention policy saved.`
                    );
                  } catch (err) {
                    setBackupMessage(err instanceof Error ? err.message : "Backup failed");
                  } finally {
                    setBusyBackup(false);
                  }
                }}
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run Backup Now</span>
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
              <label className="border-input bg-background hover:bg-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium">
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
              <div className="text-emerald-700 dark:text-emerald-300">{backupMessage}</div>
            ) : null}

            <div className="bg-muted/20 rounded-lg border p-2.5 text-[11px]">
              <div className="font-semibold">Recent Snapshots ({backups.length})</div>
              {backups.length === 0 ? (
                <div className="text-muted-foreground mt-1">
                  No manual or nightly backups written yet. Click &ldquo;Run Backup Now&rdquo;.
                </div>
              ) : (
                <ul className="text-muted-foreground mt-1 space-y-0.5 font-mono">
                  {backups.slice(0, 4).map((b) => (
                    <li key={b.filename}>
                      {b.filename} ({Math.round(b.sizeBytes / 1024)} KB)
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <Card id="hosting-comparison">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <span>Always-On Hosting Options &amp; Trade-Offs</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Compare deployment choices for continuous background ingestion, SQLite persistence,
              and scheduled Telegram/Email alerts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="bg-muted/25 rounded-lg border p-2.5">
              <div className="flex items-center justify-between font-semibold">
                <span>1. Railway (Recommended for this architecture)</span>
                <Badge variant="success">Best Fit</Badge>
              </div>
              <p className="text-muted-foreground mt-1">
                Free Plan ($1 credit, sleeps after ~5–10m idle, 0.5 GB volume);{" "}
                <strong>Hobby $5/mo</strong> stays always-on with persistent SQLite volume
                (~$0.15/GB/mo) so built-in <code className="bg-muted px-1">node-cron</code>{" "}
                briefings and alerts run unmodified.
              </p>
            </div>
            <div className="bg-muted/25 rounded-lg border p-2.5">
              <div className="flex items-center justify-between font-semibold">
                <span>2. Render</span>
                <Badge variant="outline">Alternative</Badge>
              </div>
              <p className="text-muted-foreground mt-1">
                Free web tier spins down after 15m idle and free Postgres expires after 30 days.{" "}
                <strong>Starter ($7/mo + $0.25/GB persistent disk)</strong> keeps Next.js &amp;
                SQLite continuously live without code changes.
              </p>
            </div>
            <div className="bg-muted/25 rounded-lg border p-2.5">
              <div className="flex items-center justify-between font-semibold">
                <span>3. Vercel Hobby + External Cron &amp; DB</span>
                <Badge variant="outline">Serverless Split</Badge>
              </div>
              <p className="text-muted-foreground mt-1">
                Vercel Hobby is free for personal use (100 GB transfer, 1M invocations), but has no
                persistent disk for SQLite or long-lived{" "}
                <code className="bg-muted px-1">node-cron</code>; requires migrating SQLite to
                Turso/Postgres and using external cron triggers.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
