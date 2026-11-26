"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Box, Calculator, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { PayoffDiagramChart } from "@/components/charts/PayoffDiagramChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import {
  analyzeOptionPayoff,
  type ManualOptionLeg,
  type PayoffLabInput,
} from "@/lib/options/payoff";
import type { NearTermScenarioItem } from "@/lib/scenarios/types";
import { buildOptionSurfaceScene } from "@/lib/three/option-surface";

const LazyThreeSceneViewport = dynamic(() => import("@/components/three/ThreeSceneViewport"), {
  ssr: false,
  loading: () => (
    <div className="bg-muted/20 flex h-[430px] items-center justify-center rounded-xl border text-sm">
      Loading 3D Option Value Surface...
    </div>
  ),
});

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
  return formatCurrency(val, { decimals: 0, signed: true });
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
  const [show3dSurface, setShow3dSurface] = React.useState(false);
  const [surfaceIvShiftPct, setSurfaceIvShiftPct] = React.useState(0);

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
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Calculator className="h-5 w-5 text-sky-700 dark:text-sky-300" aria-hidden="true" />
            <span>Offline Options Payoff &amp; Black-Scholes Lab</span>
          </CardTitle>
          <CardDescription className="prose-measure mt-1 text-sm leading-relaxed">
            Runs locally in your browser with zero network calls. Test defined-risk spreads,
            protective puts, collars, Greeks, and scenario outcomes.
          </CardDescription>
          <div className="mt-2">
            <Badge variant="outline">Offline Black-Scholes ready</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-sm font-medium">Load preset:</span>
            {DEFAULT_PRESETS.map((p) => (
              <Button
                key={p.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => applyPreset(p)}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Ticker symbol</span>
              <Input
                value={symbol}
                aria-label="Payoff Lab Symbol"
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Spot price (USD)</span>
              <Input
                type="number"
                step={0.5}
                value={spotPrice}
                aria-label="Payoff Lab Spot Price"
                onChange={(e) => setSpotPrice(Number(e.target.value))}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Risk-free rate (%)</span>
              <Input
                type="number"
                step={0.1}
                value={rfrPct}
                aria-label="Payoff Lab Risk Free Rate"
                onChange={(e) => setRfrPct(Number(e.target.value))}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Hedged underlying shares</span>
              <Input
                type="number"
                step={100}
                min={0}
                value={underlyingShares}
                aria-label="Payoff Lab Underlying Shares"
                onChange={(e) => setUnderlyingShares(Number(e.target.value))}
                className="tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="eyebrow text-muted-foreground font-semibold">
                Option legs ({legs.length} of 4)
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={legs.length >= 4}
                onClick={addLeg}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add leg</span>
              </Button>
            </div>

            <div className="space-y-2.5">
              {legs.map((leg, idx) => (
                <div
                  key={leg.id}
                  data-testid={`payoff-leg-${idx}`}
                  className="bg-muted/25 grid gap-3 rounded-lg border p-3 sm:grid-cols-4 lg:grid-cols-8 lg:items-end"
                >
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Side</span>
                    <select
                      value={leg.side}
                      aria-label={`Leg ${idx + 1} side`}
                      onChange={(e) =>
                        updateLeg(idx, {
                          side: e.target.value === "short" ? "short" : "long",
                        })
                      }
                      className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    >
                      <option value="long">Long (+)</option>
                      <option value="short">Short (−)</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Contract type</span>
                    <select
                      value={leg.optionType}
                      aria-label={`Leg ${idx + 1} type`}
                      onChange={(e) =>
                        updateLeg(idx, {
                          optionType: e.target.value === "put" ? "put" : "call",
                        })
                      }
                      className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    >
                      <option value="call">Call</option>
                      <option value="put">Put</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Strike ($)</span>
                    <Input
                      type="number"
                      step={1}
                      value={leg.strike}
                      aria-label={`Leg ${idx + 1} strike`}
                      onChange={(e) => updateLeg(idx, { strike: Number(e.target.value) })}
                      className="h-9 text-sm tabular-nums"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Premium ($)</span>
                    <Input
                      type="number"
                      step={0.05}
                      value={leg.premium}
                      aria-label={`Leg ${idx + 1} premium`}
                      onChange={(e) => updateLeg(idx, { premium: Number(e.target.value) })}
                      className="h-9 text-sm tabular-nums"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Contracts</span>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={leg.contracts}
                      aria-label={`Leg ${idx + 1} qty`}
                      onChange={(e) => updateLeg(idx, { contracts: Number(e.target.value) })}
                      className="h-9 text-sm tabular-nums"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Days to expiry</span>
                    <Input
                      type="number"
                      min={1}
                      max={730}
                      value={leg.dte}
                      aria-label={`Leg ${idx + 1} DTE`}
                      onChange={(e) => updateLeg(idx, { dte: Number(e.target.value) })}
                      className="h-9 text-sm tabular-nums"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-muted-foreground">Implied vol (%)</span>
                    <Input
                      type="number"
                      step={0.5}
                      value={leg.ivPct}
                      aria-label={`Leg ${idx + 1} IV`}
                      onChange={(e) => updateLeg(idx, { ivPct: Number(e.target.value) })}
                      className="h-9 text-sm tabular-nums"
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
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {result.ok ? (
            <div className="space-y-5">
              {!result.data.guardrails.isDefinedRisk ||
              result.data.guardrails.policyWarnings.length > 0 ? (
                <div
                  data-testid="payoff-guardrail-banner"
                  className={`rounded-lg border p-4 text-sm ${
                    result.data.guardrails.isDefinedRisk
                      ? "border-amber-600/40 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                      : "border-red-600/50 bg-red-500/10 text-red-900 dark:text-red-200"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {result.data.guardrails.isDefinedRisk
                        ? `Permission tier notice: Level ${result.data.guardrails.requiredPermissionLevel}`
                        : "Defined-risk policy block: uncovered or same-day expiration exposure"}
                    </span>
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5">
                    {result.data.guardrails.policyWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-600/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-950 dark:text-emerald-200">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Defined-risk verified (Permission tier Level{" "}
                    {result.data.guardrails.requiredPermissionLevel}) — maximum loss is capped
                    upfront.
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="bg-muted/30 rounded-lg border p-3.5 tabular-nums">
                  <div className="text-muted-foreground text-xs">
                    {result.data.netCostUsd >= 0 ? "Net entry debit" : "Net entry credit"}
                  </div>
                  <div className="mt-1 text-lg font-bold">
                    {formatCurrency(Math.abs(result.data.netCostUsd), { decimals: 0 })}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3.5 tabular-nums">
                  <div className="text-muted-foreground text-xs">Maximum loss</div>
                  <div
                    data-testid="payoff-max-loss"
                    className="mt-1 text-lg font-bold text-red-700 dark:text-red-300"
                  >
                    {fmtUsdSigned(result.data.maxLossUsd)}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3.5 tabular-nums">
                  <div className="text-muted-foreground text-xs">Maximum gain</div>
                  <div
                    data-testid="payoff-max-gain"
                    className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    {fmtUsdSigned(result.data.maxGainUsd)}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3.5 tabular-nums">
                  <div className="text-muted-foreground text-xs">Breakeven price(s)</div>
                  <div data-testid="payoff-breakevens" className="mt-1 text-lg font-bold">
                    {result.data.breakevens.length > 0
                      ? result.data.breakevens
                          .map((b) => formatCurrency(b, { decimals: 2 }))
                          .join(" / ")
                      : "None"}
                  </div>
                </div>
                <div className="bg-muted/30 rounded-lg border p-3.5 tabular-nums">
                  <div className="text-muted-foreground text-xs">Model probability of profit</div>
                  <div className="mt-1 text-lg font-bold">
                    {formatPercent(result.data.probabilityOfProfitPct, { decimals: 1 })}
                  </div>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-3">
                <div className="min-w-0 rounded-lg border p-4 lg:col-span-2">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-semibold">
                      Expiration profit/loss (solid) versus today&apos;s estimate (dashed)
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      Delta {formatNumber(result.data.netGreeks.deltaShares, { decimals: 1 })}{" "}
                      shares · Theta{" "}
                      {formatCurrency(result.data.netGreeks.thetaUsdPerDay, { decimals: 2 })}
                      /day · Vega{" "}
                      {formatCurrency(result.data.netGreeks.vegaUsdPer1PctIv, { decimals: 2 })}/1%
                      volatility
                    </span>
                  </div>
                  <PayoffDiagramChart
                    symbol={result.data.symbol}
                    spotPrice={result.data.spotPrice}
                    breakevens={result.data.breakevens}
                    curve={result.data.curve}
                  />
                </div>

                <div className="min-w-0 rounded-lg border p-4">
                  <div className="text-base font-semibold">Payoff Across Near-Term Scenarios</div>
                  <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                    Based on current near-term model probabilities and estimated scenario prices.
                  </p>
                  <div className="mt-3 space-y-2">
                    {result.data.scenarioPayoffs.map((s) => (
                      <div
                        key={s.scenarioId}
                        className="bg-muted/20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{s.title}</div>
                          <div className="text-muted-foreground text-xs tabular-nums">
                            Odds {formatPercent(s.probability * 100, { decimals: 0 })} · Est.{" "}
                            {formatCurrency(s.projectedSpotMid, { decimals: 1 })}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-semibold tabular-nums ${
                            s.pnlMidUsd >= 0
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-red-700 dark:text-red-300"
                          }`}
                        >
                          {fmtUsdSigned(s.pnlMidUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {result.data.expectedScenarioPayoffUsd !== null ? (
                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 border-t pt-3 text-sm font-semibold tabular-nums">
                      <span>Scenario-weighted expected payoff</span>
                      <span>{fmtUsdSigned(result.data.expectedScenarioPayoffUsd)}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="rounded-lg border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-base font-semibold">
                      <Box className="text-primary h-4 w-4" aria-hidden="true" />
                      <span>3D Option Value Surface (Scene 7)</span>
                      <Badge variant="info">MODEL</Badge>
                    </div>
                    <p className="text-muted-foreground mt-1 text-xs">
                      Interactive Black-Scholes P&amp;L surface across underlying price and time
                      decay toward expiration.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShow3dSurface((v) => !v)}
                  >
                    {show3dSurface ? "Hide 3D Surface" : "Open 3D Value Surface"}
                  </Button>
                </div>

                {show3dSurface ? (
                  <div className="mt-4 space-y-4 border-t pt-4">
                    <div className="bg-muted/20 grid grid-cols-1 gap-4 rounded-lg border p-3 sm:grid-cols-2">
                      <div>
                        <div className="flex justify-between text-xs font-medium">
                          <label htmlFor="payoff-iv-shift">Implied Volatility Shift</label>
                          <span className="tabular-nums">
                            {surfaceIvShiftPct >= 0 ? "+" : ""}
                            {surfaceIvShiftPct}%
                          </span>
                        </div>
                        <input
                          id="payoff-iv-shift"
                          type="range"
                          min={-10}
                          max={25}
                          step={1}
                          value={surfaceIvShiftPct}
                          onChange={(e) => setSurfaceIvShiftPct(Number(e.target.value))}
                          className="accent-primary mt-1 w-full"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-xs font-medium">
                          <label htmlFor="payoff-rfr-slider">Risk-Free Rate</label>
                          <span className="tabular-nums">{rfrPct.toFixed(1)}%</span>
                        </div>
                        <input
                          id="payoff-rfr-slider"
                          type="range"
                          min={0}
                          max={10}
                          step={0.2}
                          value={rfrPct}
                          onChange={(e) => setRfrPct(Number(e.target.value))}
                          className="accent-primary mt-1 w-full"
                        />
                      </div>
                    </div>
                    <LazyThreeSceneViewport
                      scene={buildOptionSurfaceScene({
                        symbol: inputPayload.symbol,
                        strategyLabel: "Custom Payoff Strategy",
                        spotPrice: inputPayload.spotPrice,
                        underlyingShares: inputPayload.underlyingShares,
                        legs: inputPayload.legs,
                        ivShiftPct: surfaceIvShiftPct,
                        riskFreeRatePct: inputPayload.riskFreeRatePct,
                      })}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-red-600/40 bg-red-500/10 p-3.5 text-sm text-red-700 dark:text-red-300">
              {result.error}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
