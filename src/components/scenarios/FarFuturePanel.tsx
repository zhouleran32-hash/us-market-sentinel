"use client";

import * as React from "react";
import { Check, Edit3, Info, Landmark, Save, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <section id="far-future" className="scroll-mt-24 space-y-4" data-testid="far-future-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Landmark className="text-primary h-4 w-4" aria-hidden="true" />
            <span>Far Future Base Rates (2–5 Years &amp; 10 Years)</span>
          </h2>
          <p className="text-muted-foreground text-xs">{farFuture.dataBasisLabel}</p>
        </div>

        <Badge variant="outline" className="font-mono text-xs tabular-nums">
          Today CAPE {farFuture.currentCape?.toFixed(1) ?? "N/A"}x (Decile{" "}
          {farFuture.currentCapeDecile ?? "—"})
        </Badge>
      </div>

      {/* Disclosure Banner */}
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>{farFuture.disclosure}</span>
      </div>

      {/* CAPE Decile Empirical Table + Real Yield x Inflation Matrix */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              Shiller 1871+ CAPE Deciles vs Forward Real Returns
            </CardTitle>
            <CardDescription className="text-xs">
              Real annualized total returns (dividends reinvested where available). Current decile
              is highlighted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-muted-foreground border-b">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Decile (CAPE)</th>
                    <th className="py-2 pr-3 text-right font-medium">5Y Median</th>
                    <th className="py-2 pr-3 text-right font-medium">5Y Neg %</th>
                    <th className="py-2 pr-3 text-right font-medium">10Y Median</th>
                    <th className="py-2 pr-3 text-right font-medium">10Y 10th–90th</th>
                    <th className="py-2 text-right font-medium">10Y Neg %</th>
                  </tr>
                </thead>
                <tbody className="divide-y font-mono tabular-nums">
                  {farFuture.capeDeciles.map((row) => (
                    <tr
                      key={row.decile}
                      className={
                        row.isCurrentDecile
                          ? "bg-primary/15 text-foreground font-semibold"
                          : "hover:bg-muted/30"
                      }
                    >
                      <td className="py-1.5 pr-3 font-sans">
                        <span>{row.label}</span>
                        {row.isCurrentDecile ? (
                          <Badge variant="info" className="ml-2 px-1.5 py-0 text-[10px]">
                            Today
                          </Badge>
                        ) : null}
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        {row.real5yMedianPct !== null ? `${row.real5yMedianPct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        {row.real5yPctNegative !== null ? `${row.real5yPctNegative}%` : "—"}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-semibold">
                        {row.real10yMedianPct !== null
                          ? `${row.real10yMedianPct.toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        {row.real10yP10Pct !== null && row.real10yP90Pct !== null
                          ? `${row.real10yP10Pct.toFixed(1)}% to ${row.real10yP90Pct.toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="py-1.5 text-right">
                        {row.real10yPctNegative !== null ? `${row.real10yPctNegative}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Real 10Y Yield × Inflation Matrix (1871+)</CardTitle>
            <CardDescription className="text-xs">
              Current macro regime:{" "}
              <span className="text-foreground font-medium">{farFuture.currentRegimeLabel}</span>{" "}
              (Real 10Y {farFuture.currentRealYieldPct?.toFixed(2) ?? "—"}%, CPI{" "}
              {farFuture.currentInflationYoyPct?.toFixed(2) ?? "—"}%).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
            {farFuture.regimeMatrix.map((cell) => (
              <div
                key={`${cell.realYieldBucket}-${cell.inflationBucket}`}
                className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-xs ${
                  cell.isCurrentRegime ? "border-primary/60 bg-primary/15" : "bg-muted/20"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">
                      {cell.realYieldBucket} RY · {cell.inflationBucket} CPI
                    </span>
                    {cell.isCurrentRegime ? (
                      <Badge variant="info" className="px-1 py-0 text-[9px]">
                        Now
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-muted-foreground text-[10px]">
                    n = {cell.sampleMonths} mos
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold">
                    10Y{" "}
                    {cell.real10yMedianPct !== null ? `${cell.real10yMedianPct.toFixed(1)}%` : "—"}
                  </div>
                  <div className="text-muted-foreground text-[10px]">
                    5Y {cell.real5yMedianPct !== null ? `${cell.real5yMedianPct.toFixed(1)}%` : "—"}
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* 5 Historical Structural Scenarios (Computed directly from historical real spans, notes editable) */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">
          5 Structural Regimes (Empirical Ranges Computed Directly From Historical Windows)
        </h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {farFuture.structuralScenarios.map((sc) => (
            <Card key={sc.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">{sc.title}</CardTitle>
                    <CardDescription className="text-xs">
                      Empirical span: {sc.historicalSpanLabel} ({sc.sampleWindows10y} 10Y rolling
                      months)
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => startEdit(sc.id, sc.description)}
                    title="Edit structural thesis note"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                {editingId === sc.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      rows={3}
                      className="bg-background w-full rounded-md border p-2 text-xs"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingId === sc.id}
                        onClick={() => void saveEdit(sc.id)}
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Save note</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground leading-relaxed">
                    {sc.description}
                    {sc.isDescriptionEdited ? (
                      <span className="text-primary ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-medium">
                        <Check className="h-3 w-3" /> Edited
                      </span>
                    ) : null}
                  </p>
                )}

                <div className="bg-muted/30 grid grid-cols-3 gap-2 rounded-lg border p-2 text-center font-mono tabular-nums">
                  <div>
                    <div className="text-muted-foreground text-[10px]">5Y Real Med</div>
                    <div className="font-semibold">
                      {sc.real5yMedianPct !== null ? `${sc.real5yMedianPct.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">10Y Real Med</div>
                    <div className="font-semibold">
                      {sc.real10yMedianPct !== null ? `${sc.real10yMedianPct.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[10px]">Span Real DD</div>
                    <div className="font-semibold text-rose-400">
                      {sc.spanWorstRealDrawdownPct !== null
                        ? `-${sc.spanWorstRealDrawdownPct.toFixed(1)}%`
                        : "—"}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
