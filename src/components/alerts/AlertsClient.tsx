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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AlertsDashboardPayload } from "@/lib/alerts/engine";
import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

interface AlertsClientProps {
  initialPayload: AlertsDashboardPayload;
  timezone: DisplayTimezone;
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Alerts & Briefings</h1>
            {payload.quietHoursActiveNow ? (
              <Badge variant="warning">Quiet Hours Active</Badge>
            ) : (
              <Badge variant="success">Alerts Active</Badge>
            )}
          </div>
          <p className="text-muted-foreground text-sm">
            Automated market-risk thresholds, Telegram/Email delivery with quiet hours, and archived
            Morning Brief & NYSE Pre-Open Notes.
          </p>
        </div>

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
            <span>Evaluate Rules Now</span>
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
            <span>Send Test Alert</span>
          </Button>
        </div>
      </div>

      {bannerMsg ? (
        <div
          data-testid="alerts-status-banner"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
        >
          {bannerMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {/* Delivery Channels & Schedule Overview */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <MessageSquare className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>Telegram Bot</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <Badge variant={payload.channelStatus.telegramConfigured ? "success" : "outline"}>
              {payload.channelStatus.telegramConfigured
                ? "Bot Key & Chat ID Configured"
                : "Simulated in In-App Log (keys optional)"}
            </Badge>
            <label className="flex items-center justify-between pt-1">
              <span>Enable Telegram routing</span>
              <input
                type="checkbox"
                checked={payload.settings.telegramEnabled}
                onChange={(e) =>
                  patchAlerts(
                    { settings: { telegramEnabled: e.target.checked } },
                    "Updated Telegram preference.",
                    "tg-toggle"
                  )
                }
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Mail className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <span>Email (Resend API)</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <Badge variant={payload.channelStatus.emailConfigured ? "success" : "outline"}>
              {payload.channelStatus.emailConfigured
                ? "Resend Key & Recipient Configured"
                : "Simulated in In-App Log (keys optional)"}
            </Badge>
            <label className="flex items-center justify-between pt-1">
              <span>Enable Email routing</span>
              <input
                type="checkbox"
                checked={payload.settings.emailEnabled}
                onChange={(e) =>
                  patchAlerts(
                    { settings: { emailEnabled: e.target.checked } },
                    "Updated Email preference.",
                    "email-toggle"
                  )
                }
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Clock className="h-4 w-4 text-amber-500" aria-hidden="true" />
              <span>Quiet Hours & Schedule</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div>
              Quiet Window:{" "}
              <span className="font-mono font-semibold">
                {String(payload.settings.quietHoursStartHkt).padStart(2, "0")}:00 –{" "}
                {String(payload.settings.quietHoursEndHkt).padStart(2, "0")}:00 HKT
              </span>
            </div>
            <div className="text-muted-foreground text-[11px]">
              Morning Brief: 07:30 HKT · Pre-Open: {payload.preOpenSchedule.preOpenHktLabel}
            </div>
            <label className="flex items-center justify-between pt-1">
              <span>Respect Quiet Hours (non-critical)</span>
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
          <CardTitle className="flex items-center gap-2 text-base">
            <BellRing className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Fired Alerts & Delivery Log ({payload.events.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {payload.events.length === 0 ? (
            <div className="text-muted-foreground py-4 text-center">
              No alert events fired yet. Click &ldquo;Send Test Alert&rdquo; or &ldquo;Evaluate
              Rules Now&rdquo; above.
            </div>
          ) : (
            payload.events.map((ev) => (
              <div
                key={ev.id}
                data-testid={`alert-event-${ev.id}`}
                className="bg-muted/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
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
                      {ev.severity.toUpperCase()}
                    </Badge>
                    <span className="font-semibold">{ev.ruleLabel}</span>
                    {ev.isTest ? <Badge variant="outline">TEST</Badge> : null}
                  </div>
                  <p className="text-muted-foreground">{ev.summary}</p>
                  <div className="text-muted-foreground flex flex-wrap gap-2 text-[11px]">
                    <span>
                      {formatDisplayTime(ev.triggeredAtUtc, timezone)} ({timezone})
                    </span>
                    {Object.entries(ev.deliveryStatus).map(([ch, st]) => (
                      <span key={ch} className="font-mono">
                        {ch}: {st}
                      </span>
                    ))}
                  </div>
                </div>
                {ev.acknowledgedAtUtc ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" />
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
          <CardTitle className="flex items-center gap-2 text-base">
            <Bell className="h-4 w-4 text-sky-500" aria-hidden="true" />
            <span>Configured Risk & Macro Alert Rules ({payload.rules.length})</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Adjust thresholds or enable/disable rules interactively. Current market values reflect
            live ingested series.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="text-muted-foreground border-b">
                <th className="py-2 pr-3 font-medium">Enabled</th>
                <th className="py-2 pr-3 font-medium">Rule</th>
                <th className="py-2 pr-3 font-medium">Live Value</th>
                <th className="py-2 pr-3 font-medium">Threshold</th>
                <th className="py-2 pr-3 font-medium">Cooldown</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {payload.rules.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3">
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
                  <td className="py-2 pr-3 font-medium">{r.label}</td>
                  <td className="py-2 pr-3 font-mono">
                    {r.currentValue !== null ? `${r.currentValue} ${r.unit}` : "N/A"}
                  </td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center gap-1 font-mono">
                      <span>{r.operator}</span>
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
                        className="h-7 w-20 font-mono text-xs"
                      />
                      <span>{r.unit}</span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 font-mono">{r.cooldownMinutes}m</td>
                  <td className="py-2">
                    {r.wouldTriggerNow ? (
                      <Badge variant="danger">Breached</Badge>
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-sky-500" aria-hidden="true" />
                <span>Scheduled Briefings Archive</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Morning Brief (07:30 HKT) & NYSE Pre-Open Note (
                {payload.preOpenSchedule.preOpenHktLabel}). Facts come strictly from verified JSON
                snapshots.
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
                Generate Morning Brief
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
                Generate Pre-Open Note
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {payload.briefings.map((b, idx) => (
            <div
              key={`${b.briefingDate}-${b.kind}-${idx}`}
              className="bg-muted/20 space-y-1.5 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={b.kind === "preopen" ? "info" : "success"}>
                    {b.kind === "preopen"
                      ? "Pre-Open Note"
                      : b.kind === "manual"
                        ? "Manual Brief"
                        : "Morning Brief"}
                  </Badge>
                  <span className="font-semibold">{b.headline}</span>
                </div>
                <span className="text-muted-foreground font-mono text-[11px]">
                  {formatDisplayTime(b.generatedAtUtc, timezone)} ({timezone})
                </span>
              </div>
              <pre className="text-muted-foreground font-sans leading-relaxed whitespace-pre-wrap">
                {b.markdownBody}
              </pre>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
