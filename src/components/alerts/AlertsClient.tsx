"use client";

import * as React from "react";
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { PageHeaderSummary } from "@/components/layout/PageSummaryBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AlertsDashboardPayload } from "@/lib/alerts/engine";
import { formatCount, formatIndicatorValue, formatNumber } from "@/lib/format";
import { summarizeAlertsPage } from "@/lib/summary/page-summaries";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

interface AlertsClientProps {
  initialPayload: AlertsDashboardPayload;
  timezone: DisplayTimezone;
}

function operatorLabel(op: string): string {
  switch (op) {
    case "lt":
      return "below";
    case "lte":
      return "at or below";
    case "gt":
      return "above";
    case "gte":
      return "at or above";
    case "eq":
      return "equal to";
    default:
      return op;
  }
}

function formatAlertSummary(summary: string): string {
  return summary
    .replace(/\bthreshold\s+lt\b/gi, "threshold below")
    .replace(/\bthreshold\s+lte\b/gi, "threshold at or below")
    .replace(/\bthreshold\s+gt\b/gi, "threshold above")
    .replace(/\bthreshold\s+gte\b/gi, "threshold at or above")
    .replace(/\bthreshold\s+eq\b/gi, "threshold equal to")
    .replace(/(\d+(?:\.\d+)?)\s+%/g, "$1%")
    .replace(/(^|[\s(])-(\d)/g, "$1−$2");
}

function deliveryChannelLabel(channel: string, status: string): string {
  const chName =
    channel === "in_app"
      ? "In-app log"
      : channel === "telegram"
        ? "Telegram"
        : channel === "email"
          ? "Email"
          : channel;
  const stLabel =
    status === "delivered_in_app" || status === "sent"
      ? "delivered"
      : status === "simulated_unconfigured"
        ? "logged locally (channel keys not set)"
        : status === "skipped_quiet_hours"
          ? "held for quiet hours"
          : status === "disabled"
            ? "disabled"
            : status.replace(/_/g, " ");
  return `${chName}: ${stLabel}`;
}

export function AlertsClient({ initialPayload, timezone }: AlertsClientProps) {
  const [payload, setPayload] = React.useState(initialPayload);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function postAlertAction(body: Record<string, unknown>, successMsg: string, key: string) {
    setBusyAction(key);
    setBannerMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as AlertsDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setBannerMsg(successMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyAction(null);
    }
  }

  async function patchAlerts(body: Record<string, unknown>, successMsg: string, key: string) {
    setBusyAction(key);
    setBannerMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as AlertsDashboardPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setPayload(json);
      setBannerMsg(successMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusyAction(null);
    }
  }

  const enabledRules = payload.rules.filter((r) => r.enabled).length;
  const pageSummary = summarizeAlertsPage({
    enabledRules,
    firedCount: payload.events.length,
    quietHoursEnabled: payload.settings.quietHoursEnabled,
  });
  const tzDisplay = timezone === "America/New_York" ? "US Eastern Time" : "Hong Kong Time";

  return (
    <div className="min-w-0 space-y-6">
      <PageHeaderSummary
        title="Alerts & Briefings"
        subtitle="Automated risk threshold alerts, Telegram and Email delivery settings with quiet hours, and scheduled market briefings."
        todaySummary={pageSummary}
        badges={
          payload.quietHoursActiveNow ? (
            <Badge variant="warning">Quiet hours active</Badge>
          ) : (
            <Badge variant="success">Alerts active</Badge>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() =>
                postAlertAction(
                  { action: "evaluate" },
                  "Evaluated all alert rules against current market values.",
                  "evaluate"
                )
              }
            >
              <RefreshCw
                className={`h-4 w-4 ${busyAction === "evaluate" ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Evaluate rules now</span>
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="send-test-alert-btn"
              disabled={busyAction !== null}
              onClick={() =>
                postAlertAction(
                  { action: "test_alert" },
                  "Test alert fired and logged across active notification channels.",
                  "test_alert"
                )
              }
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Send test alert</span>
            </Button>
          </div>
        }
      />

      {bannerMsg ? (
        <div
          data-testid="alerts-status-banner"
          className="rounded-lg border border-emerald-600/35 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-950 dark:text-emerald-200"
        >
          {bannerMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="rounded-lg border border-red-600/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Delivery Channels & Schedule Overview */}
      <div className="grid items-start gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquare
                className="h-4 w-4 text-sky-700 dark:text-sky-300"
                aria-hidden="true"
              />
              <span>Telegram Bot</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Badge variant={payload.channelStatus.telegramConfigured ? "success" : "outline"}>
              {payload.channelStatus.telegramConfigured
                ? "Bot token and chat ID configured"
                : "Logged locally only (optional keys not set)"}
            </Badge>
            <label className="flex items-center justify-between pt-1">
              <span>Enable Telegram delivery</span>
              <input
                type="checkbox"
                checked={payload.settings.telegramEnabled}
                onChange={(e) =>
                  patchAlerts(
                    { settings: { telegramEnabled: e.target.checked } },
                    "Updated Telegram delivery preference.",
                    "tg-toggle"
                  )
                }
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
              <span>Email (Resend API)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Badge variant={payload.channelStatus.emailConfigured ? "success" : "outline"}>
              {payload.channelStatus.emailConfigured
                ? "Resend key and recipient configured"
                : "Logged locally only (optional keys not set)"}
            </Badge>
            <label className="flex items-center justify-between pt-1">
              <span>Enable Email delivery</span>
              <input
                type="checkbox"
                checked={payload.settings.emailEnabled}
                onChange={(e) =>
                  patchAlerts(
                    { settings: { emailEnabled: e.target.checked } },
                    "Updated Email delivery preference.",
                    "email-toggle"
                  )
                }
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              <span>Quiet Hours &amp; Schedule</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="tabular-nums">
              Quiet window:{" "}
              <strong>
                {String(payload.settings.quietHoursStartHkt).padStart(2, "0")}:00 to{" "}
                {String(payload.settings.quietHoursEndHkt).padStart(2, "0")}:00 Hong Kong Time
              </strong>
            </div>
            <div className="text-muted-foreground text-xs">
              Morning brief: 07:30 HKT · Pre-open note: {payload.preOpenSchedule.preOpenHktLabel}
            </div>
            <label className="flex items-center justify-between pt-1">
              <span>Respect quiet hours for non-critical alerts</span>
              <input
                type="checkbox"
                checked={payload.settings.quietHoursEnabled}
                onChange={(e) =>
                  patchAlerts(
                    { settings: { quietHoursEnabled: e.target.checked } },
                    "Updated quiet hours policy.",
                    "qh-toggle"
                  )
                }
              />
            </label>
          </CardContent>
        </Card>
      </div>

      {/* Fired Alert Events Archive */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <BellRing
              className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <span>Fired Alerts &amp; Delivery Log ({payload.events.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {payload.events.length === 0 ? (
            <div className="text-muted-foreground py-4 text-center">
              No alert events fired yet. Use &ldquo;Send test alert&rdquo; or &ldquo;Evaluate rules
              now&rdquo; above.
            </div>
          ) : (
            payload.events.map((ev) => (
              <div
                key={ev.id}
                data-testid={`alert-event-${ev.id}`}
                className="bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3.5"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        ev.severity === "critical"
                          ? "danger"
                          : ev.severity === "high"
                            ? "warning"
                            : "info"
                      }
                    >
                      {ev.severity === "critical"
                        ? "Critical"
                        : ev.severity === "high"
                          ? "High priority"
                          : "Info"}
                    </Badge>
                    <span className="font-semibold">{ev.ruleLabel}</span>
                    {ev.isTest ? <Badge variant="outline">Test</Badge> : null}
                  </div>
                  <p className="text-muted-foreground leading-relaxed">
                    {formatAlertSummary(ev.summary)}
                  </p>
                  <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                    <span>
                      {formatDisplayTime(ev.triggeredAtUtc, timezone)} ({tzDisplay})
                    </span>
                    {Object.entries(ev.deliveryStatus).map(([ch, st]) => (
                      <Badge key={ch} variant="outline" className="text-xs font-normal">
                        {deliveryChannelLabel(ch, st)}
                      </Badge>
                    ))}
                  </div>
                </div>
                {ev.acknowledgedAtUtc ? (
                  <Badge variant="success" className="gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Acknowledged</span>
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      postAlertAction(
                        { action: "acknowledge", eventId: ev.id },
                        "Alert event acknowledged.",
                        `ack-${ev.id}`
                      )
                    }
                  >
                    Acknowledge
                  </Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Alert Rules Matrix */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Bell className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
            <span>Configured Risk &amp; Macro Alert Rules ({payload.rules.length})</span>
          </CardTitle>
          <CardDescription className="text-sm">
            Enable rules or update thresholds. Live readings come from the latest verified market
            feeds.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-xs">
                <th className="py-2.5 pr-3 font-medium">Enabled</th>
                <th className="py-2.5 pr-3 font-medium">Rule</th>
                <th className="py-2.5 pr-3 text-right font-medium">Live reading</th>
                <th className="py-2.5 pr-3 font-medium">Trigger threshold</th>
                <th className="py-2.5 pr-3 text-right font-medium">Cooldown</th>
                <th className="py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y tabular-nums">
              {payload.rules.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3">
                    <input
                      type="checkbox"
                      aria-label={`Toggle ${r.label}`}
                      checked={r.enabled}
                      onChange={(e) =>
                        patchAlerts(
                          { rule: { ruleId: r.id, enabled: e.target.checked } },
                          `${r.label} ${e.target.checked ? "enabled" : "paused"}.`,
                          `rule-${r.id}`
                        )
                      }
                    />
                  </td>
                  <td className="py-2.5 pr-3 font-medium">{r.label}</td>
                  <td className="py-2.5 pr-3 text-right">
                    {r.currentValue !== null
                      ? formatIndicatorValue(r.currentValue, r.unit)
                      : "Unavailable"}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground text-xs">
                        {operatorLabel(r.operator)}
                      </span>
                      <Input
                        type="number"
                        step="0.05"
                        defaultValue={r.threshold}
                        aria-label={`Threshold for ${r.label}`}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v !== r.threshold) {
                            patchAlerts(
                              { rule: { ruleId: r.id, threshold: v } },
                              `Updated ${r.label} threshold to ${v}.`,
                              `thresh-${r.id}`
                            );
                          }
                        }}
                        className="h-8 w-24 text-sm tabular-nums"
                      />
                      <span className="text-muted-foreground text-xs">{r.unit}</span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    {formatCount(r.cooldownMinutes, "minute")}
                  </td>
                  <td className="py-2.5">
                    {r.wouldTriggerNow ? (
                      <Badge variant="danger">Triggered</Badge>
                    ) : (
                      <Badge variant="outline">Normal</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Briefings Archive & Scheduled Generation */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Sparkles
                  className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
                  aria-hidden="true"
                />
                <span>Scheduled Briefings Archive</span>
              </CardTitle>
              <CardDescription className="text-sm">
                Morning Brief (07:30 HKT) and US Pre-Open Note (
                {payload.preOpenSchedule.preOpenHktLabel}). Facts come strictly from stored data.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() =>
                  postAlertAction(
                    { action: "generate_briefing", kind: "morning" },
                    "Generated fresh Morning Brief.",
                    "gen-morning"
                  )
                }
              >
                Generate morning brief
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() =>
                  postAlertAction(
                    { action: "generate_briefing", kind: "preopen" },
                    "Generated fresh US Pre-Open Note.",
                    "gen-preopen"
                  )
                }
              >
                Generate pre-open note
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {payload.briefings.map((b, idx) => (
            <div
              key={`${b.briefingDate}-${b.kind}-${idx}`}
              className="bg-muted/20 space-y-2 rounded-lg border p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={b.kind === "preopen" ? "info" : "success"}>
                    {b.kind === "preopen"
                      ? "Pre-open note"
                      : b.kind === "manual"
                        ? "Manual brief"
                        : "Morning brief"}
                  </Badge>
                  <span className="font-semibold">{b.headline}</span>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {formatDisplayTime(b.generatedAtUtc, timezone)} ({tzDisplay})
                </span>
              </div>
              <pre className="text-muted-foreground prose-measure font-sans leading-relaxed whitespace-pre-wrap">
                {formatNumber(0, { decimals: 0 }) === "0" ? b.markdownBody : b.markdownBody}
              </pre>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
