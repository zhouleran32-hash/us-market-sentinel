"use client";

import * as React from "react";
import { Calendar as CalendarIcon, Plus, Trash2 } from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CalendarDashboardPayload } from "@/lib/calendar/events";
import { formatAsOf } from "@/lib/format";
import { summarizeCalendarPage } from "@/lib/summary/page-summaries";
import type { DisplayTimezone } from "@/lib/time/market-hours";

interface CalendarClientProps {
  initialPayload: CalendarDashboardPayload;
  timezone: DisplayTimezone;
}

function categoryLabel(cat: string): string {
  switch (cat) {
    case "fomc":
      return "Federal Reserve";
    case "macro_release":
    case "macro":
      return "Macro release";
    case "earnings":
      return "Earnings";
    default:
      return "Custom catalyst";
  }
}

function impactLabel(impact: string): string {
  if (impact === "high") return "High impact";
  if (impact === "medium") return "Medium impact";
  return "Low impact";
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

  const nextHigh = payload.events.find((e) => e.impactLevel === "high");
  const tzLabel = timezone === "America/New_York" ? "US Eastern Time (ET)" : "Hong Kong Time (HKT)";
  const pageSummary = summarizeCalendarPage({
    upcomingCount: payload.events.length,
    nextHighEventTitle: nextHigh?.title,
    nextHighEventDate: nextHigh ? formatAsOf(nextHigh.eventDate) : undefined,
  });

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Macro & Earnings Calendar"
        subtitle={`Federal Reserve policy meetings, recurring inflation and employment releases, tracked earnings, and custom reminders displayed in ${tzLabel}.`}
        todaySummary={pageSummary}
      />

      {/* Add Custom Event */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Add Custom Catalyst or Reminder</CardTitle>
          <CardDescription className="text-sm">
            Saved locally in SQLite so options expirations, Treasury auctions, or macro dates stay
            on your radar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddEvent} className="grid gap-3 sm:grid-cols-6 sm:items-end">
            <label className="space-y-1.5 text-sm sm:col-span-2">
              <span className="text-muted-foreground font-medium">Event title</span>
              <Input
                required
                placeholder="e.g., Treasury 30-Year Bond Auction"
                aria-label="Calendar Event Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Date</span>
              <Input
                required
                type="date"
                aria-label="Calendar Event Date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Time (HKT)</span>
              <Input
                required
                type="time"
                aria-label="Calendar Event Time"
                value={eventTimeHkt}
                onChange={(e) => setEventTimeHkt(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="text-muted-foreground font-medium">Expected impact</span>
              <select
                aria-label="Calendar Event Impact"
                value={impactLevel}
                onChange={(e) => setImpactLevel(e.target.value as "high" | "medium" | "low")}
                className="border-input bg-background h-10 w-full rounded-md border px-2.5 text-sm"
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
            ["all", "All upcoming"],
            ["macro", "Federal Reserve & macro releases"],
            ["earnings", "Tracked earnings"],
            ["custom", "Custom catalysts"],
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
          <CardTitle className="flex items-center gap-2 text-lg">
            <CalendarIcon
              className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
              aria-hidden="true"
            />
            <span>Upcoming Catalysts ({visibleEvents.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {visibleEvents.map((ev) => (
            <div
              key={ev.id}
              data-testid={`calendar-event-${ev.id}`}
              className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3.5"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="font-semibold">{ev.title}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium tabular-nums">{formatAsOf(ev.eventDate)}</span>
                  <span className="text-muted-foreground tabular-nums">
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
                    {impactLabel(ev.impactLevel)}
                  </Badge>
                  <Badge variant="outline">{categoryLabel(ev.category)}</Badge>
                </div>
                {ev.note ? (
                  <p className="text-muted-foreground prose-measure text-sm leading-relaxed">
                    {ev.note}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-xs">{ev.sourceName}</span>
                {ev.isEditable && ev.dbId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(ev.dbId!)}
                    aria-label={`Delete event ${ev.title}`}
                  >
                    <Trash2 className="h-4 w-4 text-red-700 dark:text-red-300" aria-hidden="true" />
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
