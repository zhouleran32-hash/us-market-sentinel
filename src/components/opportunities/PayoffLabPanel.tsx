"use client";

import * as React from "react";
import { AlertTriangle, Calculator, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { PayoffDiagramChart } from "@/components/charts/PayoffDiagramChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  analyzeOptionPayoff,
  type ManualOptionLeg,
  type PayoffLabInput,
} from "@/lib/options/payoff";
import type { NearTermScenarioItem } from "@/lib/scenarios/types";

export interface PayoffLabPreset {
  label: string;
  symbol: string;
  spotPrice: number;
  underlyingShares: number;
  legs: ManualOptionLeg[];
}

const DEFAULT_PRESETS: PayoffLabPreset[] = [
  {
    label: "SPY Bull Call Debit Spread",
    symbol: "SPY",
    spotPrice: 590,
    underlyingShares: 0,
    legs: [
      {
        id: "leg-1",
        optionType: "call",
        side: "long",
        strike: 585,
        premium: 13.4,
        contracts: 1,
        dte: 45,
        ivPct: 17.5,
      },
      {
        id: "leg-2",
        optionType: "call",
        side: "short",
        strike: 615,
        premium: 2.9,
        contracts: 1,
        dte: 45,
        ivPct: 16.2,
      },
    ],
  },
  {
    label: "SPY Bear Put Hedge Spread",
    symbol: "SPY",
    spotPrice: 590,
    underlyingShares: 0,
    legs: [
      {
        id: "leg-1",
        optionType: "put",
        side: "long",
        strike: 565,
        premium: 6.2,
        contracts: 1,
        dte: 90,
        ivPct: 19.5,
      },
      {
        id: "leg-2",
        optionType: "put",
        side: "short",
        strike: 500,
        premium: 1.5,
        contracts: 1,
        dte: 90,
        ivPct: 23.0,
      },
    ],
  },
  {
    label: "Collar (+100 Shares)",
    symbol: "MSFT",
    spotPrice: 425,
    underlyingShares: 100,
    legs: [
      {
        id: "leg-1",
        optionType: "put",
        side: "long",
        strike: 395,
        premium: 5.8,
        contracts: 1,
        dte: 45,
        ivPct: 24.0,
      },
      {
        id: "leg-2",
        optionType: "call",
        side: "short",
        strike: 455,
        premium: 4.9,
        contracts: 1,
        dte: 45,
        ivPct: 22.0,
      },
    ],
  },
  {
    label: "Naked Short Call (Blocked Guardrail Demo)",
    symbol: "SPY",
    spotPrice: 590,
    underlyingShares: 0,
    legs: [
      {
        id: "leg-1",
        optionType: "call",
        side: "short",
        strike: 610,
        premium: 3.4,
        contracts: 1,
        dte: 45,
        ivPct: 17.0,
      },
    ],
  },
];

interface PayoffLabPanelProps {
  scenarios: NearTermScenarioItem[];
  riskFreeRatePct: number;
  externalPreset?: PayoffLabPreset | null;
}

function fmtUsdSigned(val: number | null): string {
  if (val === null) return "Unlimited";
  const prefix = val >= 0 ? "+" : "-";
  return `${prefix}$${Math.abs(val).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export function PayoffLabPanel({
  scenarios,
  riskFreeRatePct,
  externalPreset,
}: PayoffLabPanelProps) {
  const [symbol, setSymbol] = React.useState(externalPreset?.symbol ?? "SPY");
  const [spotPrice, setSpotPrice] = React.useState(externalPreset?.spotPrice ?? 590);
  const [rfrPct, setRfrPct] = React.useState(riskFreeRatePct || 4.3);
  const [underlyingShares, setUnderlyingShares] = React.useState(
    externalPreset?.underlyingShares ?? 0
  );
  const [legs, setLegs] = React.useState<ManualOptionLeg[]>(
    externalPreset?.legs ?? DEFAULT_PRESETS[0]!.legs
  );

  const inputPayload: PayoffLabInput = React.useMemo(
    () => ({
      symbol: symbol.trim().toUpperCase() || "CUSTOM",
      spotPrice: Math.max(1, Number(spotPrice) || 100),
      riskFreeRatePct: Math.max(0, Math.min(20, Number(rfrPct) || 0)),
      dividendYieldPct: 1.2,
      underlyingShares: Math.max(0, Math.round(Number(underlyingShares) || 0)),
      legs: legs.map((l) => ({
        ...l,
        strike: Math.max(0.5, Number(l.strike) || 1),
        premium: Math.max(0, Number(l.premium) || 0),
        contracts: Math.max(1, Math.round(Number(l.contracts) || 1)),
        dte: Math.max(1, Math.round(Number(l.dte) || 30)),
        ivPct: Math.max(1, Number(l.ivPct) || 20),
      })),
      scenarios: scenarios.map((s) => ({
        id: s.id,
        title: `${s.id}: ${s.shortLabel}`,
        probability: s.probabilityPct / 100,
        spxReturnMinPct: s.spxReturnRangePct[0],
        spxReturnMaxPct: s.spxReturnRangePct[1],
        betaAdjustment: symbol.toUpperCase() === "QQQ" ? 1.24 : 1.0,
      })),
    }),
    [symbol, spotPrice, rfrPct, underlyingShares, legs, scenarios]
  );

  const result = React.useMemo(() => {
    try {
      return { ok: true as const, data: analyzeOptionPayoff(inputPayload) };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid inputs",
      };
    }
  }, [inputPayload]);

  function applyPreset(p: PayoffLabPreset) {
    setSymbol(p.symbol);
    setSpotPrice(p.spotPrice);
    setUnderlyingShares(p.underlyingShares);
    setLegs(p.legs.map((l, idx) => ({ ...l, id: `leg-${idx + 1}` })));
  }

  function updateLeg(idx: number, patch: Partial<ManualOptionLeg>) {
    setLegs((prev) => prev.map((leg, i) => (i === idx ? { ...leg, ...patch } : leg)));
  }

  function addLeg() {
    if (legs.length >= 4) return;
    const baseStrike = Math.round((spotPrice || 100) / 5) * 5;
    setLegs((prev) => [
      ...prev,
      {
        id: `leg-${prev.length + 1}-${Date.now()}`,
        optionType: "put",
        side: "long",
        strike: baseStrike,
        premium: 4.5,
        contracts: 1,
        dte: 45,
        ivPct: 22,
      },
    ]);
  }

  function removeLeg(idx: number) {
    if (legs.length <= 1) return;
    setLegs((prev) => prev.filter((_, i) => i !== idx));
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Calculator className="h-5 w-5 text-sky-500" aria-hidden="true" />
                <span>Offline Options Payoff & Black-Scholes Lab</span>
              </CardTitle>
              <CardDescription>
                Runs 100% locally in-browser with zero network calls or API keys. Test defined-risk
                spreads, protective puts, collars, Greeks, and Scenario P&L manually.
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-xs">
              Offline Black-Scholes Ready
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs font-medium">Load preset:</span>
            {DEFAULT_PRESETS.map((p) => (
              <Button
                key={p.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => applyPreset(p)}
                className="text-xs"
              >
                {p.label}
              </Button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Symbol</span>
              <Input
                value={symbol}
                aria-label="Payoff Lab Symbol"
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Spot Price ($)</span>
              <Input
                type="number"
                step={0.5}
                value={spotPrice}
                aria-label="Payoff Lab Spot Price"
                onChange={(e) => setSpotPrice(Number(e.target.value))}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Risk-Free Rate (%)</span>
              <Input
                type="number"
                step={0.1}
                value={rfrPct}
                aria-label="Payoff Lab Risk Free Rate"
                onChange={(e) => setRfrPct(Number(e.target.value))}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Hedge Underlying Shares</span>
              <Input
                type="number"
                step={100}
                min={0}
                value={underlyingShares}
                aria-label="Payoff Lab Underlying Shares"
                onChange={(e) => setUnderlyingShares(Number(e.target.value))}
                className="font-mono"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide uppercase">
                Option Legs ({legs.length}/4)
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={legs.length >= 4}
                onClick={addLeg}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Leg</span>
              </Button>
            </div>

            <div className="space-y-2">
              {legs.map((leg, idx) => (
                <div
                  key={leg.id}
                  data-testid={`payoff-leg-${idx}`}
                  className="bg-muted/25 grid gap-2 rounded-lg border p-2.5 sm:grid-cols-8 sm:items-end"
                >
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">Side</span>
                    <select
                      value={leg.side}
                      aria-label={`Leg ${idx + 1} side`}
                      onChange={(e) =>
                        updateLeg(idx, {
                          side: e.target.value === "short" ? "short" : "long",
                        })
                      }
                      className="border-input bg-background h-8 w-full rounded-md border px-2 text-xs"
                    >
                      <option value="long">Long (+)</option>
                      <option value="short">Short (-)</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">Type</span>
                    <select
                      value={leg.optionType}
                      aria-label={`Leg ${idx + 1} type`}
                      onChange={(e) =>
                        updateLeg(idx, {
                          optionType: e.target.value === "put" ? "put" : "call",
                        })
                      }
                      className="border-input bg-background h-8 w-full rounded-md border px-2 text-xs"
                    >
                      <option value="call">Call</option>
                      <option value="put">Put</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">Strike ($)</span>
                    <Input
                      type="number"
                      step={1}
                      value={leg.strike}
                      aria-label={`Leg ${idx + 1} strike`}
                      onChange={(e) => updateLeg(idx, { strike: Number(e.target.value) })}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">Premium ($)</span>
                    <Input
                      type="number"
                      step={0.05}
                      value={leg.premium}
                      aria-label={`Leg ${idx + 1} premium`}
                      onChange={(e) => updateLeg(idx, { premium: Number(e.target.value) })}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">Qty</span>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={leg.contracts}
                      aria-label={`Leg ${idx + 1} qty`}
                      onChange={(e) => updateLeg(idx, { contracts: Number(e.target.value) })}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">DTE</span>
                    <Input
                      type="number"
                      min={1}
                      max={730}
                      value={leg.dte}
                      aria-label={`Leg ${idx + 1} DTE`}
                      onChange={(e) => updateLeg(idx, { dte: Number(e.target.value) })}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="text-muted-foreground">IV (%)</span>
                    <Input
                      type="number"
                      step={0.5}
                      value={leg.ivPct}
                      aria-label={`Leg ${idx + 1} IV`}
                      onChange={(e) => updateLeg(idx, { ivPct: Number(e.target.value) })}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={legs.length <= 1}
                      onClick={() => removeLeg(idx)}
                      aria-label={`Remove leg ${idx + 1}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {result.ok ? (
            <div className="space-y-4">
              {!result.data.guardrails.isDefinedRisk ||
              result.data.guardrails.policyWarnings.length > 0 ? (
                <div
                  data-testid="payoff-guardrail-banner"
                  className={`rounded-lg border p-3 text-xs ${
                    result.data.guardrails.isDefinedRisk
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                      : "border-rose-500/50 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {result.data.guardrails.isDefinedRisk
                        ? `Permission Tier Notice: Level ${result.data.guardrails.requiredPermissionLevel}`
                        : "Defined-Risk Policy Block: Uncovered or 0DTE Exposure"}
                    </span>
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {result.data.guardrails.policyWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>
                    Defined-Risk Verified (Permission Tier Level{" "}
                    {result.data.guardrails.requiredPermissionLevel}) — max loss bounded upfront.
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="bg-muted/30 rounded-lg border p-3">
                  <div className="text-muted-foreground text-[11px]">
                    {result.data.netCostUsd >= 0 ? "Net Entry Debit" : "Net Entry Credit"}
                  </div>
                  <div className="font-mono text-base font-bold">
                    ${Math.abs(result.data.netCostUsd).toLocaleString("en-US")}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3">
                  <div className="text-muted-foreground text-[11px]">Max Risk / Loss</div>
                  <div
                    data-testid="payoff-max-loss"
                    className="font-mono text-base font-bold text-rose-600 dark:text-rose-400"
                  >
                    {fmtUsdSigned(result.data.maxLossUsd)}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3">
                  <div className="text-muted-foreground text-[11px]">Max Profit</div>
                  <div
                    data-testid="payoff-max-gain"
                    className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    {fmtUsdSigned(result.data.maxGainUsd)}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3">
                  <div className="text-muted-foreground text-[11px]">Breakeven Price(s)</div>
                  <div data-testid="payoff-breakevens" className="font-mono text-base font-bold">
                    {result.data.breakevens.length > 0
                      ? result.data.breakevens.map((b) => `$${b.toFixed(2)}`).join(" / ")
                      : "None"}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3">
                  <div className="text-muted-foreground text-[11px]">Lognormal PoP (Model)</div>
                  <div className="font-mono text-base font-bold">
                    {result.data.probabilityOfProfitPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="min-w-0 rounded-lg border p-3 lg:col-span-2">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">
                      Expiry P&L (solid) vs Today T+0 Black-Scholes Value (dashed)
                    </span>
                    <span className="text-muted-foreground font-mono">
                      Delta {result.data.netGreeks.deltaShares.toFixed(1)} sh · Theta $
                      {result.data.netGreeks.thetaUsdPerDay.toFixed(2)}/d · Vega $
                      {result.data.netGreeks.vegaUsdPer1PctIv.toFixed(2)}/1%IV
                    </span>
                  </div>
                  <PayoffDiagramChart
                    symbol={result.data.symbol}
                    spotPrice={result.data.spotPrice}
                    breakevens={result.data.breakevens}
                    curve={result.data.curve}
                  />
                </div>

                <div className="min-w-0 rounded-lg border p-3">
                  <div className="text-xs font-semibold">Payoff Across Near-Term Scenarios</div>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Depends on Phase 4 scenario probabilities & range estimates.
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {result.data.scenarioPayoffs.map((s) => (
                      <div
                        key={s.scenarioId}
                        className="bg-muted/20 flex items-center justify-between rounded border px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-medium">{s.title}</div>
                          <div className="text-muted-foreground text-[10px]">
                            Prob {(s.probability * 100).toFixed(0)}% · Est. spot $
                            {s.projectedSpotMid.toFixed(1)}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-mono font-semibold ${
                            s.pnlMidUsd >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {fmtUsdSigned(s.pnlMidUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {result.data.expectedScenarioPayoffUsd !== null ? (
                    <div className="mt-2 flex items-center justify-between border-t pt-2 text-xs font-semibold">
                      <span>Scenario-Weighted Exp. Payoff</span>
                      <span className="font-mono">
                        {fmtUsdSigned(result.data.expectedScenarioPayoffUsd)}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              {result.error}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
