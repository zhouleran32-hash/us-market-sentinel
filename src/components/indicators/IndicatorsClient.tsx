"use client";

import * as React from "react";
import { RefreshCw, Save, Search } from "lucide-react";
import { IndicatorTileCard } from "@/components/indicators/IndicatorTileCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RISK_CATEGORIES } from "@/config/series-catalog";
import type { IndicatorTileView, ManualValuationInputs } from "@/lib/ingestion/store";
import type { AppOperatingMode } from "@/lib/mode";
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Indicators</h1>
          <p className="text-muted-foreground text-sm">
            Every series tracked across the 9 risk categories, showing explicit units, deltas,
            sparklines, and source links.
          </p>
        </div>
        {mode !== "DEMO" ? (
          <Button type="button" onClick={handleSyncAll} disabled={syncing}>
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{syncing ? "Syncing..." : "Sync All Data"}</span>
          </Button>
        ) : null}
      </div>

      {syncBanner ? (
        <div role="status" className="bg-card rounded-lg border px-4 py-2.5 text-sm">
          {syncBanner}
        </div>
      ) : null}

      {/* Summary Badges */}
      <div className="flex flex-wrap gap-2">
        <Badge variant="default">Total Indicators: {tiles.length}</Badge>
        <Badge variant="success">Fresh: {freshCount}</Badge>
        <Badge variant="warning">Stale / N/A: {naOrStaleCount}</Badge>
        {keyMissingCount > 0 ? (
          <Badge variant="warning">Awaiting FRED_API_KEY: {keyMissingCount}</Badge>
        ) : null}
      </div>

      {/* Manual Forward P/E Input (SPEC.md 2.3) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Manual Valuation Inputs (SPEC 2.3)</CardTitle>
          <CardDescription>
            No reliable free API publishes index-level S&amp;P 500 Forward P/E. Enter your reading
            and date to compute the live Equity Risk Premium.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveForwardPe} className="flex flex-wrap items-end gap-3">
            <div className="w-40 space-y-1">
              <label htmlFor="forward-pe" className="block text-xs font-medium">
                S&amp;P 500 Forward P/E
              </label>
              <Input
                id="forward-pe"
                type="number"
                step="0.1"
                min="5"
                max="80"
                placeholder="e.g. 21.5"
                value={forwardPe}
                onChange={(e) => setForwardPe(e.target.value)}
                className="h-9 font-mono"
              />
            </div>
            <div className="w-44 space-y-1">
              <label htmlFor="forward-pe-date" className="block text-xs font-medium">
                As-of Date
              </label>
              <Input
                id="forward-pe-date"
                type="date"
                value={forwardPeAsOf}
                onChange={(e) => setForwardPeAsOf(e.target.value)}
                className="h-9 font-mono"
              />
            </div>
            <Button type="submit" size="sm" disabled={savingPe || mode === "DEMO"}>
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingPe ? "Saving..." : "Save & Update ERP"}</span>
            </Button>
            {peMessage ? <span className="text-xs text-emerald-500">{peMessage}</span> : null}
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
              className="h-10 pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status filter">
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

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category filter">
          {["All", ...RISK_CATEGORIES].map((cat) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={selectedCategory === cat ? "secondary" : "ghost"}
              onClick={() => setSelectedCategory(cat)}
              className="h-8 text-xs"
            >
              {cat}
            </Button>
          ))}
        </div>
      </div>

      {/* Indicator Tiles Grid */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground py-8 text-center text-sm">
            No indicators match the active search or filter.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((tile) => (
            <IndicatorTileCard key={tile.id} tile={tile} timezone={timezone} />
          ))}
        </div>
      )}
    </div>
  );
}
