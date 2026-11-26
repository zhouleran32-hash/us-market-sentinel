"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, Save, Search } from "lucide-react";
import { IndicatorTileCard } from "@/components/indicators/IndicatorTileCard";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RISK_CATEGORIES } from "@/config/series-catalog";
import type { IndicatorTileView, ManualValuationInputs } from "@/lib/ingestion/store";
import type { AppOperatingMode } from "@/lib/mode";
import { summarizeIndicatorsPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface IndicatorsClientProps {
  initialTiles: IndicatorTileView[];
  initialManual: ManualValuationInputs;
  mode: AppOperatingMode;
  timezone: DisplayTimezone;
}

export function IndicatorsClient({
  initialTiles,
  initialManual,
  mode,
  timezone,
}: IndicatorsClientProps) {
  const [tiles, setTiles] = React.useState<IndicatorTileView[]>(initialTiles);
  const [selectedCategory, setSelectedCategory] = React.useState<string>("All");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "fresh" | "attention">("all");
  const [search, setSearch] = React.useState("");
  const [syncing, setSyncing] = React.useState(false);
  const [syncBanner, setSyncBanner] = React.useState<string | null>(null);

  const [forwardPe, setForwardPe] = React.useState(
    initialManual.forwardPe ? String(initialManual.forwardPe) : ""
  );
  const [forwardPeAsOf, setForwardPeAsOf] = React.useState(
    initialManual.forwardPeAsOf ?? new Date().toISOString().slice(0, 10)
  );
  const [savingPe, setSavingPe] = React.useState(false);
  const [peMessage, setPeMessage] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    const res = await fetch("/api/indicators", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { tiles: IndicatorTileView[] };
      setTiles(json.tiles);
    }
  }, []);

  React.useEffect(() => {
    if (mode === "DEMO") return;
    const id = window.setInterval(() => {
      void reload();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [mode, reload]);

  async function handleSyncAll() {
    setSyncing(true);
    setSyncBanner(null);
    try {
      const res = await fetch("/api/ingest/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "all" }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setSyncBanner(json.error ?? "Sync failed.");
        return;
      }
      setSyncBanner("All available data providers synced.");
      await reload();
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveForwardPe(e: React.FormEvent) {
    e.preventDefault();
    setSavingPe(true);
    setPeMessage(null);
    try {
      const num = forwardPe.trim() ? Number(forwardPe.trim()) : null;
      const res = await fetch("/api/valuation/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          forwardPe: num,
          forwardPeAsOf: num ? forwardPeAsOf : null,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setPeMessage(json.error ?? "Could not save Forward P/E.");
        return;
      }
      setPeMessage("Saved Forward P/E and recalculated Equity Risk Premium.");
      await reload();
    } finally {
      setSavingPe(false);
    }
  }

  const freshCount = tiles.filter((t) => t.value !== null && !t.isStale).length;
  const keyMissingCount = tiles.filter((t) => t.status === "key_missing").length;
  const naOrStaleCount = tiles.filter((t) => t.value === null || t.isStale).length;
  const highestRiskTile = [...tiles]
    .filter((t) => t.risk?.rawRisk01 !== null && t.risk?.rawRisk01 !== undefined)
    .sort((a, b) => (b.risk?.rawRisk01 ?? 0) - (a.risk?.rawRisk01 ?? 0))[0];
  const peTile = tiles.find((t) => t.seriesId === "yahoo:SPY_TRAILING_PE");

  const filtered = tiles.filter((tile) => {
    if (selectedCategory !== "All" && tile.category !== selectedCategory) return false;
    if (statusFilter === "fresh" && (tile.value === null || tile.isStale)) return false;
    if (statusFilter === "attention" && tile.value !== null && !tile.isStale) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        tile.label.toLowerCase().includes(q) ||
        tile.seriesId.toLowerCase().includes(q) ||
        tile.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const todaySummary = summarizeIndicatorsPage({
    total: tiles.length,
    fresh: freshCount,
    stale: naOrStaleCount,
    highestRiskLabel: highestRiskTile?.label,
  });

  return (
    <div className="space-y-6">
      <PageHeaderSummary
        title="Indicators"
        subtitle="Every tracked macro, credit, valuation, liquidity, and volatility series with explicit units and verified sources."
        badges={
          <>
            <Badge variant="default">Total indicators: {tiles.length}</Badge>
            <Badge variant="success">Fresh: {freshCount}</Badge>
            <Badge variant="warning">Stale or missing: {naOrStaleCount}</Badge>
            {keyMissingCount > 0 ? (
              <Badge variant="warning">Awaiting FRED API key: {keyMissingCount}</Badge>
            ) : null}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/audit"
              className="hover:bg-muted inline-flex h-10 items-center rounded-lg border px-3.5 text-[14px] font-medium transition-colors"
            >
              Data Audit
            </Link>
            {mode !== "DEMO" ? (
              <Button type="button" onClick={() => void handleSyncAll()} disabled={syncing}>
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{syncing ? "Syncing..." : "Sync All Data"}</span>
              </Button>
            ) : null}
          </div>
        }
        todaySummary={todaySummary}
      />

      {syncBanner ? (
        <div role="status" className="bg-card rounded-xl border px-5 py-3 text-[14px]">
          {syncBanner}
        </div>
      ) : null}

      {/* Manual Forward P/E Input + Monthly Reminder */}
      <Card id="valuation-inputs">
        <CardHeader>
          <CardTitle>Manual Forward P/E Input</CardTitle>
          <CardDescription>
            No reliable free API publishes index-level S&amp;P 500 Forward P/E. When left blank, the
            dashboard falls back to a SPY trailing P/E proxy.
          </CardDescription>
          {peTile?.auditMeta?.usingProxy ? (
            <div className="pt-1">
              <Badge variant="warning">Proxy: trailing P/E currently in use</Badge>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {peTile?.auditMeta?.needsMonthlyReminder && peTile.auditMeta.reminderText ? (
            <div className="rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-[14px] leading-[1.5] text-amber-900 dark:text-amber-200">
              {peTile.auditMeta.reminderText}
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleSaveForwardPe(e)}
            className="flex flex-wrap items-end gap-4"
          >
            <div className="w-48 space-y-1.5">
              <label htmlFor="forward-pe" className="block text-[14px] font-medium">
                S&amp;P 500 Forward P/E
              </label>
              <Input
                id="forward-pe"
                type="number"
                step="0.1"
                min="5"
                max="80"
                placeholder="21.5"
                value={forwardPe}
                onChange={(e) => setForwardPe(e.target.value)}
                className="h-10 text-[15px] tabular-nums"
              />
            </div>
            <div className="w-48 space-y-1.5">
              <label htmlFor="forward-pe-date" className="block text-[14px] font-medium">
                Observation date
              </label>
              <Input
                id="forward-pe-date"
                type="date"
                value={forwardPeAsOf}
                onChange={(e) => setForwardPeAsOf(e.target.value)}
                className="h-10 text-[15px] tabular-nums"
              />
            </div>
            <Button type="submit" disabled={savingPe || mode === "DEMO"}>
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{savingPe ? "Saving..." : "Save & Update ERP"}</span>
            </Button>
            {peMessage ? (
              <span className="text-[14px] font-medium text-emerald-700 dark:text-emerald-300">
                {peMessage}
              </span>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {/* Search & Category Filters */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative max-w-sm flex-1">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              type="search"
              placeholder="Search indicator or ticker..."
              aria-label="Search indicators"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 pl-9 text-[15px]"
            />
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Status filter">
            {(
              [
                ["all", "All"],
                ["fresh", "Fresh"],
                ["attention", "Stale / N/A"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                type="button"
                size="sm"
                variant={statusFilter === val ? "default" : "outline"}
                onClick={() => setStatusFilter(val)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Category filter">
          {["All", ...RISK_CATEGORIES].map((cat) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={selectedCategory === cat ? "secondary" : "ghost"}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </Button>
          ))}
        </div>
      </div>

      {/* Indicator Tiles Grid */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground py-8 text-center text-[15px]">
            No indicators match the active search or filter.
          </CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((tile) => (
            <IndicatorTileCard key={tile.id} tile={tile} timezone={timezone} />
          ))}
        </div>
      )}
    </div>
  );
}
