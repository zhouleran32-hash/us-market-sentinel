"use client";

import * as React from "react";
import { Check, Edit3, Info, Landmark, Save, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent, formatRatio } from "@/lib/format";
import type { FarFutureReport } from "@/lib/scenarios/types";

export function FarFuturePanel({
  farFuture,
  onSaveStructuralNote,
}: {
  farFuture: FarFutureReport;
  onSaveStructuralNote: (scenarioId: string, description: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draftText, setDraftText] = React.useState("");
  const [savingId, setSavingId] = React.useState<string | null>(null);

  function startEdit(id: string, current: string) {
    setEditingId(id);
    setDraftText(current);
  }

  async function saveEdit(id: string) {
    if (!draftText.trim()) return;
    setSavingId(id);
    try {
      await onSaveStructuralNote(id, draftText.trim());
      setEditingId(null);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section id="far-future" className="scroll-mt-24 space-y-5" data-testid="far-future-panel">
      <div className="space-y-2">
        <h2 className="flex items-center gap-2 text-[22px] leading-[1.25] font-semibold">
          <Landmark className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Far Future Base Rates (2 to 5 Years &amp; 10 Years)</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="tabular-nums">
            Today CAPE {formatRatio(farFuture.currentCape)} (Decile{" "}
            {farFuture.currentCapeDecile ?? "—"})
          </Badge>
        </div>
        <p className="text-muted-foreground max-w-[70ch] text-[15px] leading-[1.5]">
          {farFuture.dataBasisLabel}
        </p>
      </div>

      {/* Disclosure Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-[14px] leading-[1.5] text-amber-900 dark:text-amber-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="max-w-[70ch]">{farFuture.disclosure}</span>
      </div>

      {/* CAPE Decile Empirical Table + Real Yield x Inflation Matrix */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Shiller 1871+ CAPE Deciles vs Forward Real Returns</CardTitle>
            <CardDescription>
              Real annualized total returns (inflation-adjusted). Today’s valuation decile is
              highlighted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px]">
                <thead className="text-muted-foreground border-b text-[13px]">
                  <tr>
                    <th className="py-2.5 pr-3 font-semibold">Decile (CAPE)</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">5Y Median</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">5Y Negative Share</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">10Y Median</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">10Y Range (10th–90th)</th>
                    <th className="py-2.5 text-right font-semibold">10Y Negative Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {farFuture.capeDeciles.map((row) => (
                    <tr
                      key={row.decile}
                      className={
                        row.isCurrentDecile
                          ? "text-foreground bg-sky-500/12 font-semibold"
                          : "hover:bg-muted/30"
                      }
                    >
                      <td className="py-2 pr-3">
                        <span>{row.label}</span>
                        {row.isCurrentDecile ? (
                          <Badge variant="info" className="ml-2">
                            Today
                          </Badge>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        {formatPercent(row.real5yMedianPct, { decimals: 1 })}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        {row.real5yPctNegative !== null
                          ? formatPercent(row.real5yPctNegative, { decimals: 0 })
                          : "N/A"}
                      </td>
                      <td className="py-2 pr-3 text-right font-semibold">
                        {formatPercent(row.real10yMedianPct, { decimals: 1 })}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        {row.real10yP10Pct !== null && row.real10yP90Pct !== null
                          ? `${formatPercent(row.real10yP10Pct, { decimals: 1 })} to ${formatPercent(row.real10yP90Pct, { decimals: 1 })}`
                          : "N/A"}
                      </td>
                      <td className="py-2 text-right">
                        {row.real10yPctNegative !== null
                          ? formatPercent(row.real10yPctNegative, { decimals: 0 })
                          : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Real 10-Year Yield &amp; Inflation Regimes</CardTitle>
            <CardDescription className="tabular-nums">
              Current macro regime:{" "}
              <span className="text-foreground font-medium">{farFuture.currentRegimeLabel}</span>{" "}
              (Real yield {formatPercent(farFuture.currentRealYieldPct, { decimals: 2 })}, inflation{" "}
              {formatPercent(farFuture.currentInflationYoyPct, { decimals: 2 })}).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            {farFuture.regimeMatrix.map((cell) => (
              <div
                key={`${cell.realYieldBucket}-${cell.inflationBucket}`}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-[14px] ${
                  cell.isCurrentRegime ? "border-sky-600/50 bg-sky-500/12" : "bg-muted/25"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      {cell.realYieldBucket} real yield · {cell.inflationBucket} inflation
                    </span>
                    {cell.isCurrentRegime ? <Badge variant="info">Now</Badge> : null}
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-[13px] tabular-nums">
                    {cell.sampleMonths.toLocaleString("en-US")} historical months
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="font-semibold">
                    {formatPercent(cell.real5yMedianPct, { decimals: 1 })}
                  </div>
                  <div className="text-muted-foreground text-[12px]">5-year median</div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Structural Long-Horizon Backdrop Cards */}
      <div className="grid items-start gap-6 md:grid-cols-3">
        {farFuture.structuralScenarios.map((sc) => {
          const isEditing = editingId === sc.id;
          return (
            <Card key={sc.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{sc.title}</CardTitle>
                  {sc.isDescriptionEdited ? <Badge variant="info">Edited</Badge> : null}
                </div>
                <CardDescription className="tabular-nums">
                  {sc.historicalSpanLabel} · 5-year median{" "}
                  {formatPercent(sc.real5yMedianPct, { decimals: 1, signed: true })} · 10-year
                  median {formatPercent(sc.real10yMedianPct, { decimals: 1, signed: true })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-[14px]">
                {isEditing ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={4}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      aria-label={`Structural note for ${sc.title}`}
                      className="bg-background w-full rounded-lg border p-2.5 text-[14px] leading-[1.5]"
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingId === sc.id}
                        onClick={() => void saveEdit(sc.id)}
                      >
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Save</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingId(null)}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-muted-foreground leading-[1.5]">{sc.description}</p>
                    <button
                      type="button"
                      aria-label={`Edit structural scenario ${sc.title}`}
                      onClick={() => startEdit(sc.id, sc.description)}
                      className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer rounded p-1"
                    >
                      {sc.isDescriptionEdited ? (
                        <Check
                          className="h-4 w-4 text-emerald-700 dark:text-emerald-300"
                          aria-hidden="true"
                        />
                      ) : (
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 border-t pt-2.5 text-[13px] tabular-nums">
                  <div>
                    <span className="text-muted-foreground">Real CAGR: </span>
                    <span className="font-medium">
                      {formatPercent(sc.spanTotalRealCagrPct, { decimals: 1, signed: true })}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Worst real drop: </span>
                    <span className="font-medium text-red-700 dark:text-red-300">
                      {sc.spanWorstRealDrawdownPct !== null
                        ? formatPercent(-Math.abs(sc.spanWorstRealDrawdownPct), {
                            decimals: 1,
                            signed: true,
                          })
                        : "Unavailable"}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
