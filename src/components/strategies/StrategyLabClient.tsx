"use client";

import * as React from "react";
import { AlertTriangle, BarChart3, ShieldCheck, SlidersHorizontal, TrendingUp } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAsOf, formatNumber, formatPercent } from "@/lib/format";
import type { StrategyBacktestPayload, StrategyRuleId } from "@/lib/strategies/types";
import { summarizeStrategyLabPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

const emptySubscribe = () => () => {};

function useIsMounted() {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

interface StrategyLabClientProps {
  initialData: StrategyBacktestPayload;
  timezone: DisplayTimezone;
}

export function StrategyLabClient({ initialData, timezone }: StrategyLabClientProps) {
  const isMounted = useIsMounted();
  const [data, setData] = React.useState<StrategyBacktestPayload>(initialData);
  const [asset, setAsset] = React.useState<"SPY" | "QQQ">(initialData.asset);
  const [ruleId, setRuleId] = React.useState<StrategyRuleId>(initialData.ruleMeta.id);
  const [txCostBps, setTxCostBps] = React.useState(initialData.txCostBps);
  const [slippageBps, setSlippageBps] = React.useState(initialData.slippageBps);
  const [param1, setParam1] = React.useState(initialData.ruleMeta.param1Default);
  const [param2, setParam2] = React.useState(initialData.ruleMeta.param2Default);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const runQuery = React.useCallback(
    async (next: {
      asset: "SPY" | "QQQ";
      ruleId: StrategyRuleId;
      txCostBps: number;
      slippageBps: number;
      param1?: number;
      param2?: number;
    }) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch("/api/strategy-lab", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        const json = (await res.json()) as StrategyBacktestPayload & { error?: string };
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setData(json);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to compute strategy backtest.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const handleRuleChange = (nextRule: StrategyRuleId) => {
    const meta = data.allRules.find((r) => r.id === nextRule) ?? data.ruleMeta;
    setRuleId(nextRule);
    setParam1(meta.param1Default);
    setParam2(meta.param2Default);
    void runQuery({
      asset,
      ruleId: nextRule,
      txCostBps,
      slippageBps,
      param1: meta.param1Default,
      param2: meta.param2Default,
    });
  };

  const handleAssetChange = (nextAsset: "SPY" | "QQQ") => {
    setAsset(nextAsset);
    void runQuery({ asset: nextAsset, ruleId, txCostBps, slippageBps, param1, param2 });
  };

  // Split curve cleanly into greyed In-Sample vs vivid Out-of-Sample segment for honest visualization (SPEC 2.21)
  const chartRows = React.useMemo(() => {
    const firstOosIdx = data.equityCurve.findIndex((p) => p.segment === "out_of_sample");
    return data.equityCurve.map((pt, idx) => {
      const isTransitionPoint = firstOosIdx > 0 && idx === firstOosIdx - 1;
      return {
        ...pt,
        strategyInSampleEquity:
          pt.segment === "in_sample" || idx === firstOosIdx ? pt.strategyEquity : null,
        strategyOutOfSampleEquity:
          pt.segment === "out_of_sample" || isTransitionPoint ? pt.strategyEquity : null,
      };
    });
  }, [data.equityCurve]);

  const distinctP1 = React.useMemo(
    () => Array.from(new Set(data.heatmapCells.map((c) => c.param1Val))).sort((a, b) => a - b),
    [data.heatmapCells]
  );
  const distinctP2 = React.useMemo(
    () => Array.from(new Set(data.heatmapCells.map((c) => c.param2Val))).sort((a, b) => a - b),
    [data.heatmapCells]
  );

  const selectedRuleMeta = React.useMemo(
    () => data.allRules.find((r) => r.id === ruleId) ?? data.ruleMeta,
    [data.allRules, data.ruleMeta, ruleId]
  );

  const summaryText = summarizeStrategyLabPage({
    asset: data.asset,
    ruleName: data.ruleMeta.name,
    oosCagrPct: data.outOfSampleMetrics.cagrPct,
    buyHoldOosCagrPct: data.buyHoldOosMetrics.cagrPct,
    oosMaxDrawdownPct: data.outOfSampleMetrics.maxDrawdownPct,
    combinationsTestedCount: data.combinationsTestedCount,
  });

  const activeTaxWarning =
    data.outOfSampleMetrics.taxDragWarning ?? data.fullSampleDefaultMetrics.taxDragWarning;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Strategy Lab"
        subtitle="Educational historical rule backtests against Buy and Hold with transaction costs, next-bar execution, and walk-forward checks."
        todaySummary={summaryText}
        badges={
          <>
            <Badge variant={data.mode === "DEMO" ? "warning" : "success"}>
              {data.mode === "DEMO" ? "Demo data" : "Live history"}
            </Badge>
            <Badge variant="outline">
              Window: {formatAsOf(data.dataWindowStart, timezone)} to{" "}
              {formatAsOf(data.dataWindowEnd, timezone)}
            </Badge>
            <Badge variant="info">
              {data.combinationsTestedCount} parameter combinations tested
            </Badge>
          </>
        }
      />

      {/* Honesty Rules Banner (SPEC 2.21) */}
      <div
        role="note"
        data-testid="strategy-honesty-banner"
        className="flex items-start gap-3 rounded-xl border border-amber-600/40 bg-amber-500/10 px-4 py-3 text-[15px] text-amber-950 dark:text-amber-200"
      >
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300"
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="font-semibold text-pretty">{data.honestyBanner}</p>
          <p className="text-[14px] text-slate-800 dark:text-slate-200">
            Signals calculated at daily close take effect on the following trading bar (zero
            look-ahead). Every run shows Buy and Hold right beside the strategy and grays out
            in-sample optimization history.
          </p>
        </div>
      </div>

      {/* Interactive Controls Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-[18px] font-semibold">
            <SlidersHorizontal className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Rule Selection, Asset &amp; Friction Settings</span>
          </CardTitle>
          <CardDescription className="text-[14px]">{selectedRuleMeta.shortDesc}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-medium text-slate-700 dark:text-slate-300">
                Benchmark Asset:
              </span>
              {(["SPY", "QQQ"] as const).map((sym) => (
                <Button
                  key={sym}
                  type="button"
                  size="sm"
                  data-testid={`strategy-asset-${sym}`}
                  variant={asset === sym ? "default" : "outline"}
                  onClick={() => handleAssetChange(sym)}
                >
                  {sym}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[14px]">
              <label className="flex items-center gap-2">
                <span className="text-slate-700 dark:text-slate-300">
                  Transaction cost (basis points):
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={txCostBps}
                  onChange={(e) => setTxCostBps(Number(e.target.value))}
                  data-testid="strategy-tx-cost-input"
                  className="border-border bg-background w-20 rounded-md border px-2.5 py-1 text-[14px] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-slate-700 dark:text-slate-300">Slippage (basis points):</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={slippageBps}
                  onChange={(e) => setSlippageBps(Number(e.target.value))}
                  className="border-border bg-background w-20 rounded-md border px-2.5 py-1 text-[14px] tabular-nums"
                />
              </label>
              <Button
                type="button"
                size="sm"
                disabled={loading}
                data-testid="strategy-run-btn"
                onClick={() =>
                  void runQuery({ asset, ruleId, txCostBps, slippageBps, param1, param2 })
                }
              >
                {loading ? "Simulating..." : "Apply Costs & Parameters"}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.allRules.map((rule) => {
              const selected = rule.id === ruleId;
              return (
                <button
                  key={rule.id}
                  type="button"
                  data-testid={`strategy-rule-${rule.id}`}
                  onClick={() => handleRuleChange(rule.id)}
                  className={`rounded-lg border px-3.5 py-2.5 text-left transition ${
                    selected
                      ? "border-primary bg-primary/12 text-foreground ring-primary ring-1"
                      : "border-border bg-card hover:bg-muted/40"
                  }`}
                >
                  <div className="text-[14px] font-semibold">{rule.name}</div>
                  <div className="mt-1 text-[13px] text-slate-700 dark:text-slate-300">
                    Default: {rule.param1Default} {rule.param1Unit} · {rule.param2Default}{" "}
                    {rule.param2Unit}
                  </div>
                </button>
              );
            })}
          </div>

          {ruleId !== "buy_and_hold" ? (
            <div className="border-border/70 bg-muted/20 grid grid-cols-1 gap-4 rounded-lg border p-4 sm:grid-cols-2">
              <div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-[14px]">
                  <label htmlFor="strategy-p1" className="font-medium">
                    {selectedRuleMeta.param1Label}
                  </label>
                  <span className="font-semibold tabular-nums">
                    {param1} {selectedRuleMeta.param1Unit}
                  </span>
                </div>
                <input
                  id="strategy-p1"
                  type="range"
                  min={selectedRuleMeta.param1Min}
                  max={selectedRuleMeta.param1Max}
                  step={selectedRuleMeta.param1Step}
                  value={param1}
                  onChange={(e) => setParam1(Number(e.target.value))}
                  className="accent-primary mt-1.5 w-full"
                />
              </div>
              <div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-[14px]">
                  <label htmlFor="strategy-p2" className="font-medium">
                    {selectedRuleMeta.param2Label}
                  </label>
                  <span className="font-semibold tabular-nums">
                    {param2} {selectedRuleMeta.param2Unit}
                  </span>
                </div>
                <input
                  id="strategy-p2"
                  type="range"
                  min={selectedRuleMeta.param2Min}
                  max={selectedRuleMeta.param2Max}
                  step={selectedRuleMeta.param2Step}
                  value={param2}
                  onChange={(e) => setParam2(Number(e.target.value))}
                  className="accent-primary mt-1.5 w-full"
                />
              </div>
            </div>
          ) : null}

          {errorMsg ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-[14px] text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Main Out-of-Sample vs In-Sample vs Buy & Hold Equity Curve */}
      <Card>
        <CardHeader className="pb-2">
          <div className="text-[12px] font-semibold tracking-wider text-slate-600 uppercase dark:text-slate-300">
            Out-of-Sample Walk-Forward Result vs Buy and Hold
          </div>
          <CardTitle className="mt-1 flex items-center gap-2 text-[18px] font-semibold">
            <TrendingUp className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Cumulative Growth of 100 ({data.asset})</span>
          </CardTitle>
          <CardDescription className="text-[14px]">
            Grey line before {formatAsOf(data.oosWindowStart, timezone)} shows in-sample warm-up.
            Solid blue curve shows true out-of-sample walk-forward results beside dashed green Buy
            and Hold.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="h-[320px] w-full min-w-0">
            {isMounted && chartRows.length > 2 ? (
              <ResponsiveContainer width="100%" height={320} minWidth={0}>
                <LineChart data={chartRows} margin={{ top: 18, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} minTickGap={48} />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    tickFormatter={(v) => formatNumber(Number(v), { decimals: 0 })}
                    width={64}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      formatNumber(Number(val ?? 0), { decimals: 1 }),
                      String(name),
                    ]}
                    labelFormatter={(lbl) => `Date: ${lbl}`}
                    contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
                  />
                  <ReferenceLine
                    x={data.oosWindowStart}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    label={{
                      value: "Out-of-sample starts",
                      position: "insideTopLeft",
                      fill: "#d97706",
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="strategyInSampleEquity"
                    name="Strategy (in-sample greyed)"
                    stroke="#94a3b8"
                    strokeWidth={1.75}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="strategyOutOfSampleEquity"
                    name="Strategy (out-of-sample)"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="buyHoldEquity"
                    name="Buy and Hold"
                    stroke="#10b981"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="bg-muted/30 flex h-full items-center justify-center rounded-lg border text-[14px]">
                Loading equity curve...
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[14px] font-semibold">Drawdown From Peak (%)</div>
            <div className="h-[190px] w-full min-w-0">
              {isMounted && chartRows.length > 2 ? (
                <ResponsiveContainer width="100%" height={190} minWidth={0}>
                  <AreaChart data={chartRows} margin={{ top: 6, right: 16, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="date" tick={{ fontSize: 12 }} minTickGap={48} />
                    <YAxis
                      domain={["auto", 0]}
                      tick={{ fontSize: 12 }}
                      tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
                      width={54}
                    />
                    <Tooltip
                      formatter={(val, name) => [`${Number(val ?? 0).toFixed(1)}%`, String(name)]}
                      contentStyle={{ fontSize: "13px", borderRadius: "8px" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="buyHoldDrawdownPct"
                      name="Buy and Hold drawdown"
                      stroke="#10b981"
                      fill="#10b981"
                      fillOpacity={0.12}
                      strokeWidth={1.5}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="strategyDrawdownPct"
                      name="Strategy drawdown"
                      stroke="#ef4444"
                      fill="#ef4444"
                      fillOpacity={0.18}
                      strokeWidth={1.75}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : null}
            </div>
          </div>

          <div className="text-[13px] text-slate-700 dark:text-slate-300">
            <div>{data.seriesDescription}</div>
            <div>{data.cashYieldNote}</div>
          </div>
        </CardContent>
      </Card>

      {activeTaxWarning ? (
        <div
          data-testid="strategy-tax-drag-warning"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[14px] text-amber-900 dark:text-amber-200"
        >
          <strong>Tax-Drag Warning:</strong> {activeTaxWarning}
        </div>
      ) : null}

      {/* Always Compare Strategy Side-by-Side Beside Buy and Hold */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-[18px] font-semibold">
            Performance Scorecard: {data.ruleMeta.name} Beside Buy and Hold
          </CardTitle>
          <CardDescription className="text-[14px]">
            Out-of-sample walk-forward period ({formatAsOf(data.oosWindowStart, timezone)} to{" "}
            {formatAsOf(data.dataWindowEnd, timezone)}) plus full-history fixed-parameter figures.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[680px] border-collapse text-left text-[14px]">
              <thead className="bg-muted/60 text-muted-foreground border-b text-[12px]">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Metric</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">
                    Strategy (Out-of-Sample)
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">
                    Buy and Hold (Out-of-Sample)
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">
                    Strategy (Full Sample Default)
                  </th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">
                    Buy and Hold (Full Sample)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Compound Annual Growth Rate</td>
                  <td className="px-3.5 py-2.5 text-right font-semibold">
                    {formatPercent(data.outOfSampleMetrics.cagrPct, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldOosMetrics.cagrPct, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.fullSampleDefaultMetrics.cagrPct, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldFullMetrics.cagrPct, { decimals: 2 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Annualized Volatility</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.outOfSampleMetrics.volatilityPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldOosMetrics.volatilityPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.fullSampleDefaultMetrics.volatilityPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldFullMetrics.volatilityPct, { decimals: 1 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Maximum Drawdown</td>
                  <td className="px-3.5 py-2.5 text-right font-semibold text-red-700 dark:text-red-300">
                    {formatPercent(data.outOfSampleMetrics.maxDrawdownPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-red-700 dark:text-red-300">
                    {formatPercent(data.buyHoldOosMetrics.maxDrawdownPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.fullSampleDefaultMetrics.maxDrawdownPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldFullMetrics.maxDrawdownPct, { decimals: 1 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Sharpe Ratio</td>
                  <td className="px-3.5 py-2.5 text-right font-semibold">
                    {formatNumber(data.outOfSampleMetrics.sharpe, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.buyHoldOosMetrics.sharpe, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.fullSampleDefaultMetrics.sharpe, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.buyHoldFullMetrics.sharpe, { decimals: 2 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Sortino Ratio</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.outOfSampleMetrics.sortino, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.buyHoldOosMetrics.sortino, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.fullSampleDefaultMetrics.sortino, { decimals: 2 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatNumber(data.buyHoldFullMetrics.sortino, { decimals: 2 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Time in Market</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.outOfSampleMetrics.timeInMarketPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldOosMetrics.timeInMarketPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.fullSampleDefaultMetrics.timeInMarketPct, { decimals: 1 })}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {formatPercent(data.buyHoldFullMetrics.timeInMarketPct, { decimals: 1 })}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Completed Trades</td>
                  <td className="px-3.5 py-2.5 text-right">{data.outOfSampleMetrics.tradeCount}</td>
                  <td className="px-3.5 py-2.5 text-right">{data.buyHoldOosMetrics.tradeCount}</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {data.fullSampleDefaultMetrics.tradeCount}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">{data.buyHoldFullMetrics.tradeCount}</td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Worst 12 Months</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {data.outOfSampleMetrics.worst12mReturnPct !== null
                      ? formatPercent(data.outOfSampleMetrics.worst12mReturnPct, { decimals: 1 })
                      : "Unavailable"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {data.buyHoldOosMetrics.worst12mReturnPct !== null
                      ? formatPercent(data.buyHoldOosMetrics.worst12mReturnPct, { decimals: 1 })
                      : "Unavailable"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {data.fullSampleDefaultMetrics.worst12mReturnPct !== null
                      ? formatPercent(data.fullSampleDefaultMetrics.worst12mReturnPct, {
                          decimals: 1,
                        })
                      : "Unavailable"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {data.buyHoldFullMetrics.worst12mReturnPct !== null
                      ? formatPercent(data.buyHoldFullMetrics.worst12mReturnPct, { decimals: 1 })
                      : "Unavailable"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Parameter Sensitivity Heatmap & Walk-Forward Fold Breakdown */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-[18px] font-semibold">
              <BarChart3 className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Parameter Sensitivity Heatmap ({data.combinationsTestedCount} Combinations Tried)
              </span>
            </CardTitle>
            <CardDescription className="text-[14px]">
              Cells compare Sharpe ratio and annual return difference versus Buy and Hold across{" "}
              {data.heatmapAxis1Label} × {data.heatmapAxis2Label}. Sharp islands expose overfitting
              risk.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.heatmapCells.length <= 1 ? (
              <p className="text-[14px] text-slate-700 dark:text-slate-300">
                Buy and Hold uses a single fixed 100% equity allocation with zero timing parameters.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[480px] border-collapse text-center text-[13px] tabular-nums">
                  <thead className="bg-muted/60 text-muted-foreground border-b">
                    <tr>
                      <th className="px-2.5 py-2 text-left font-semibold">
                        {data.heatmapAxis1Label} \ {data.heatmapAxis2Label}
                      </th>
                      {distinctP2.map((p2) => {
                        const sampleCell = data.heatmapCells.find((c) => c.param2Val === p2);
                        return (
                          <th key={p2} className="px-2.5 py-2 font-semibold">
                            {sampleCell?.param2Label ?? p2}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {distinctP1.map((p1) => {
                      const rowSample = data.heatmapCells.find((c) => c.param1Val === p1);
                      return (
                        <tr key={p1}>
                          <td className="bg-muted/25 px-2.5 py-2 text-left font-semibold">
                            {rowSample?.param1Label ?? p1}
                          </td>
                          {distinctP2.map((p2) => {
                            const cell = data.heatmapCells.find(
                              (c) => c.param1Val === p1 && c.param2Val === p2
                            );
                            if (!cell) return <td key={p2}>—</td>;
                            const beatsBh = cell.excessCagrVsBuyHoldPct > 0;
                            const bgClass = beatsBh
                              ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                              : cell.excessCagrVsBuyHoldPct > -1.5
                                ? "bg-amber-500/12 text-amber-950 dark:text-amber-200"
                                : "bg-red-500/15 text-red-900 dark:text-red-200";
                            return (
                              <td key={p2} className={`px-2 py-2 ${bgClass}`}>
                                <div className="font-semibold">Sharpe {cell.sharpe.toFixed(2)}</div>
                                <div className="text-[12px]">
                                  {cell.excessCagrVsBuyHoldPct >= 0 ? "+" : ""}
                                  {cell.excessCagrVsBuyHoldPct.toFixed(1)}% vs Buy &amp; Hold
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-[18px] font-semibold">
              <ShieldCheck className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Walk-Forward Parameter Folds &amp; All 6 Rules Summary</span>
            </CardTitle>
            <CardDescription className="text-[14px]">
              Each out-of-sample fold selects parameters using only prior training history, then
              evaluates unseen future bars.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.walkForwardFolds.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[440px] border-collapse text-left text-[13px] tabular-nums">
                  <thead className="bg-muted/60 text-muted-foreground border-b">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Fold Window</th>
                      <th className="px-2.5 py-2 font-semibold">Picked on Train</th>
                      <th className="px-2.5 py-2 text-right font-semibold">Rule Compound Return</th>
                      <th className="px-2.5 py-2 text-right font-semibold">
                        Buy &amp; Hold Return
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.walkForwardFolds.map((fold) => (
                      <tr key={fold.foldIndex}>
                        <td className="px-2.5 py-2 font-medium">{fold.testRange}</td>
                        <td className="px-2.5 py-2">{fold.selectedParamsLabel}</td>
                        <td className="px-2.5 py-2 text-right font-semibold">
                          {formatPercent(fold.outOfSampleCagrPct, { decimals: 1 })}
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          {formatPercent(fold.buyHoldOosCagrPct, { decimals: 1 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[440px] border-collapse text-left text-[13px] tabular-nums">
                <thead className="bg-muted/60 text-muted-foreground border-b">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">All 6 Rules (Out-of-Sample)</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Annual Return</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Max Drawdown</th>
                    <th className="px-2.5 py-2 text-right font-semibold">Sharpe</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.allRulesComparison.map((row) => (
                    <tr
                      key={row.ruleId}
                      className={row.ruleId === ruleId ? "bg-primary/10 font-semibold" : undefined}
                    >
                      <td className="px-2.5 py-2">{row.name}</td>
                      <td className="px-2.5 py-2 text-right">
                        {formatPercent(row.oosCagrPct, { decimals: 1 })}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatPercent(row.oosMaxDrawdownPct, { decimals: 1 })}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {formatNumber(row.oosSharpe, { decimals: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
