"use client";

import * as React from "react";
import { Calendar as CalendarIcon, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CalendarDashboardPayload } from "@/lib/calendar/events";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface CalendarClientProps {
  initialPayload: CalendarDashboardPayload;
  timezone: DisplayTimezone;
}

export function CalendarClient({ initialPayload, timezone }: CalendarClientProps) {
  const [payload, setPayload] = React.useState(initialPayload);
  const [filterCat, setFilterCat] = React.useState<string>("all");
  const [title, setTitle] = React.useState("");
  const [eventDate, setEventDate] = React.useState(initialPayload.asOfDate);
  const [eventTimeHkt, setEventTimeHkt] = React.useState("21:30");
  const [ticker, setTicker] = React.useState("");
  const [impactLevel, setImpactLevel] = React.useState<"high" | "medium" | "low">("medium");
  const [saving, setSaving] = React.useState(false);

  const visibleEvents = payload.events.filter((e) => {
    if (filterCat === "all") return true;
    if (filterCat === "macro") {
      return e.category === "fomc" || e.category === "macro_release" || e.category === "macro";
    }
    if (filterCat === "earnings") return e.category === "earnings";
    return e.isEditable;
  });

  async function handleAddEvent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          eventDate,
          eventTimeHkt,
          ticker: ticker.trim() || null,
          impactLevel,
          category: "custom",
        }),
      });
      if (res.ok) {
        setPayload((await res.json()) as CalendarDashboardPayload);
        setTitle("");
        setTicker("");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(dbId: number) {
    const res = await fetch(`/api/calendar?id=${dbId}`, { method: "DELETE" });
    if (res.ok) {
      setPayload((await res.json()) as CalendarDashboardPayload);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Macro & Earnings Calendar</h1>
        <p className="text-muted-foreground text-sm">
          Federal Reserve FOMC dates, recurring BLS/BEA inflation & jobs releases, tracked earnings,
          and custom catalysts shown in {timezone}.
        </p>
      </div>

      {/* Add Custom Event */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add Custom Catalyst or Reminder</CardTitle>
          <CardDescription className="text-xs">
            Stored locally in SQLite so options expirations, Treasury auctions, or macro risk dates
            stay on your radar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddEvent} className="grid gap-3 sm:grid-cols-6 sm:items-end">
            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="text-muted-foreground font-medium">Event Title</span>
              <Input
                required
                placeholder="e.g., Treasury 30Y Bond Auction"
                aria-label="Calendar Event Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Date</span>
              <Input
                required
                type="date"
                aria-label="Calendar Event Date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Time (HKT)</span>
              <Input
                required
                type="time"
                aria-label="Calendar Event Time"
                value={eventTimeHkt}
                onChange={(e) => setEventTimeHkt(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground font-medium">Impact</span>
              <select
                aria-label="Calendar Event Impact"
                value={impactLevel}
                onChange={(e) => setImpactLevel(e.target.value as "high" | "medium" | "low")}
                className="border-input bg-background h-10 w-full rounded-md border px-2 text-xs"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
            <Button type="submit" disabled={saving}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Event</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All Upcoming"],
            ["macro", "FOMC & Macro Releases"],
            ["earnings", "Tracked Earnings"],
            ["custom", "Custom Catalysts"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={filterCat === key ? "default" : "outline"}
            onClick={() => setFilterCat(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Event List */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarIcon className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>Upcoming Catalysts ({visibleEvents.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {visibleEvents.map((ev) => (
            <div
              key={ev.id}
              data-testid={`calendar-event-${ev.id}`}
              className="bg-muted/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{ev.eventDate}</span>
                  <span className="text-muted-foreground font-mono text-[11px]">
                    {timezone === "America/New_York"
                      ? ev.eventTimeEtLabel
                      : `${ev.eventTimeHkt} HKT`}
                  </span>
                  <Badge
                    variant={
                      ev.impactLevel === "high"
                        ? "danger"
                        : ev.impactLevel === "medium"
                          ? "warning"
                          : "outline"
                    }
                  >
                    {ev.impactLevel.toUpperCase()}
                  </Badge>
                  <Badge variant="outline">{ev.category.replace("_", " ")}</Badge>
                </div>
                <div className="font-semibold">{ev.title}</div>
                {ev.note ? <p className="text-muted-foreground">{ev.note}</p> : null}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-[11px]">{ev.sourceName}</span>
                {ev.isEditable && ev.dbId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(ev.dbId!)}
                    aria-label={`Delete event ${ev.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
