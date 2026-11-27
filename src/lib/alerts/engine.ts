import type Database from "better-sqlite3";
import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  AlertChannelSettingsSchema,
  DEFAULT_ALERT_CHANNEL_SETTINGS,
  DEFAULT_ALERT_RULES,
  getNysePreOpenScheduleHkt,
  isInsideQuietHoursHkt,
  type AlertChannelSettings,
  type AlertOperator,
} from "@/config/alerts";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { loadNewsDashboardPayload } from "@/lib/news/pipeline";
import type { DailyBriefingView } from "@/lib/news/types";
import { loadLatestQuantRunsMap } from "@/lib/quant/promotion";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

const ALERT_SETTINGS_KEY = "alerts:settings_v1";

export interface AlertChannelConfigStatus {
  telegramConfigured: boolean;
  emailConfigured: boolean;
  inAppConfigured: boolean;
}

export interface AlertRuleView {
  id: number;
  code: string;
  label: string;
  metricKey: string;
  operator: AlertOperator;
  threshold: number;
  unit: string;
  cooldownMinutes: number;
  severity: string;
  enabled: boolean;
  channels: { inApp: boolean; telegram: boolean; email: boolean };
  lastTriggeredUtc: string | null;
  currentValue: number | null;
  wouldTriggerNow: boolean;
}

export interface AlertEventView {
  id: number;
  ruleCode: string;
  ruleLabel: string;
  severity: string;
  metricValue: number | null;
  thresholdValue: number | null;
  summary: string;
  deliveryStatus: Record<string, string>;
  isTest: boolean;
  triggeredAtUtc: string;
  acknowledgedAtUtc: string | null;
}

export interface AlertsDashboardPayload {
  mode: "DEMO" | "LIVE";
  settings: AlertChannelSettings;
  channelStatus: AlertChannelConfigStatus;
  quietHoursActiveNow: boolean;
  preOpenSchedule: ReturnType<typeof getNysePreOpenScheduleHkt>;
  rules: AlertRuleView[];
  events: AlertEventView[];
  briefings: DailyBriefingView[];
}

export function getAlertChannelConfigStatus(): AlertChannelConfigStatus {
  return {
    telegramConfigured: Boolean(
      process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
    ),
    emailConfigured: Boolean(
      process.env.RESEND_API_KEY?.trim() && process.env.ALERT_EMAIL_TO?.trim()
    ),
    inAppConfigured: true,
  };
}

export function getAlertChannelSettings(
  db?: BetterSQLite3Database<typeof schema>
): AlertChannelSettings {
  try {
    const conn = db ?? getDb();
    const row = conn
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, ALERT_SETTINGS_KEY))
      .get();
    if (!row) return { ...DEFAULT_ALERT_CHANNEL_SETTINGS };
    const parsed = AlertChannelSettingsSchema.safeParse(JSON.parse(row.valueJson));
    return parsed.success ? parsed.data : { ...DEFAULT_ALERT_CHANNEL_SETTINGS };
  } catch {
    return { ...DEFAULT_ALERT_CHANNEL_SETTINGS };
  }
}

export function saveAlertChannelSettings(
  update: Partial<AlertChannelSettings>,
  db?: BetterSQLite3Database<typeof schema>
): AlertChannelSettings {
  const merged = AlertChannelSettingsSchema.parse({
    ...getAlertChannelSettings(db),
    ...update,
  });
  const conn = db ?? getDb();
  const now = new Date().toISOString();
  conn
    .insert(schema.settings)
    .values({
      key: ALERT_SETTINGS_KEY,
      valueJson: JSON.stringify(merged),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: JSON.stringify(merged), updatedAt: now },
    })
    .run();
  return merged;
}

export function seedDefaultAlertRulesIfNeeded(db?: BetterSQLite3Database<typeof schema>): void {
  const conn = db ?? getDb();
  const now = new Date().toISOString();
  for (const spec of DEFAULT_ALERT_RULES) {
    conn
      .insert(schema.alertRules)
      .values({
        code: spec.code,
        label: spec.label,
        metricKey: spec.metricKey,
        operator: spec.operator,
        threshold: spec.threshold,
        unit: spec.unit,
        cooldownMinutes: spec.cooldownMinutes,
        severity: spec.severity,
        enabled: spec.defaultEnabled ?? true,
        channelsJson: JSON.stringify({
          inApp: true,
          telegram: true,
          email: true,
        }),
        lastTriggeredUtc: null,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
  }
}

function checkOperator(val: number | null, operator: AlertOperator, threshold: number): boolean {
  if (val === null || !Number.isFinite(val)) return false;
  switch (operator) {
    case "gt":
      return val > threshold;
    case "gte":
      return val >= threshold;
    case "lt":
      return val < threshold;
    case "lte":
      return val <= threshold;
    case "abs_gte":
      return Math.abs(val) >= threshold;
    case "eq":
      return Math.abs(val - threshold) < 1e-6;
    default:
      return false;
  }
}

export function collectCurrentAlertMetrics(params?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): Map<string, number | null> {
  const db = params?.db ?? getDb();
  const sqlite = params?.sqlite ?? getSqlite();
  const risk = getRiskDashboardPayload({ db, sqlite });
  const phase4 = getPhase4CachedBundle({ db, sqlite });
  const news = loadNewsDashboardPayload({ db });
  const pointsMap =
    getAppMode().mode === "DEMO" ? buildDemoSeriesMap() : loadAllSeriesPointsMap(sqlite);

  const metrics = new Map<string, number | null>();

  // Stored in bps via percent_to_bps catalog transform; convert back to % to match 4.0 / 4.5 / 5.0% rules.
  const hyBps = pointsMap.get("fred:BAMLH0A0HYM2")?.at(-1)?.value ?? null;
  const hy = hyBps !== null ? Number((hyBps / 100).toFixed(2)) : null;
  const vix =
    pointsMap.get("cboe:VIX")?.at(-1)?.value ?? pointsMap.get("yahoo:^VIX")?.at(-1)?.value ?? null;
  const y10 = pointsMap.get("fred:DGS10")?.at(-1)?.value ?? null;
  const t10y2y = pointsMap.get("fred:T10Y2Y")?.at(-1)?.value ?? null;
  const t10y3m = pointsMap.get("fred:T10Y3M")?.at(-1)?.value ?? null;
  const sahm = pointsMap.get("fred:SAHMREALTIME")?.at(-1)?.value ?? null;

  const minCurve =
    t10y2y !== null && t10y3m !== null ? Math.min(t10y2y, t10y3m) : (t10y2y ?? t10y3m);

  // S&P 500 vs 200-DMA %
  const spxPts = pointsMap.get("yahoo:^GSPC") ?? [];
  let spxVs200: number | null = null;
  if (spxPts.length >= 200) {
    const slice = spxPts.slice(-200);
    const sma200 = slice.reduce((s, p) => s + p.value, 0) / slice.length;
    const latest = slice.at(-1)!.value;
    if (sma200 > 0) {
      spxVs200 = Number((((latest - sma200) / sma200) * 100).toFixed(2));
    }
  }

  const abs1d = risk.deltas.change1d !== null ? Math.abs(risk.deltas.change1d) : null;
  const p10_3m = phase4.nearTerm.thresholds.reconciledSumCDE;
  const highCreditNewsCount = news.stories.filter(
    (s) =>
      s.severity >= 4 &&
      (s.eventType === "credit_stress" ||
        s.eventType === "bank_stress" ||
        s.eventType === "private_credit")
  ).length;

  metrics.set("hy_oas_pct", hy);
  metrics.set("vix_level", vix);
  metrics.set("yield_10y_pct", y10);
  metrics.set("yield_curve_min_pct", minCurve);
  metrics.set("spx_vs_200dma_pct", spxVs200);
  metrics.set("composite_1d_abs_change", abs1d);
  metrics.set("prob_10_3m_pct", p10_3m);
  metrics.set("sahm_indicator", sahm);
  metrics.set("high_sev_credit_news_count", highCreditNewsCount);

  try {
    const quantRuns = loadLatestQuantRunsMap(db);
    const lpplsVal = quantRuns.get("lppls")?.primary_metric_value ?? null;
    const arShiftVal = quantRuns.get("absorption-ratio")?.primary_metric_value ?? null;
    let stressModels = 0;
    for (const run of quantRuns.values()) {
      if (run.status === "Stress") stressModels += 1;
    }
    metrics.set("quant_lppls_confidence_pct", lpplsVal);
    metrics.set("quant_absorption_delta_ar", arShiftVal);
    metrics.set("quant_stress_count", quantRuns.size > 0 ? stressModels : null);
  } catch {
    metrics.set("quant_lppls_confidence_pct", null);
    metrics.set("quant_absorption_delta_ar", null);
    metrics.set("quant_stress_count", null);
  }

  return metrics;
}

export async function dispatchToConfiguredChannels(params: {
  title: string;
  summary: string;
  severity: string;
  channels: { inApp: boolean; telegram: boolean; email: boolean };
  settings: AlertChannelSettings;
  isTest?: boolean;
}): Promise<Record<string, string>> {
  const status: Record<string, string> = {};
  const hktHour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Hong_Kong",
      hour: "2-digit",
      hour12: false,
    }).format(new Date())
  );
  const inQuiet =
    params.settings.quietHoursEnabled &&
    !params.isTest &&
    params.severity !== "critical" &&
    isInsideQuietHoursHkt(
      hktHour,
      params.settings.quietHoursStartHkt,
      params.settings.quietHoursEndHkt
    );

  if (params.channels.inApp && params.settings.inAppEnabled) {
    status.in_app = "delivered_in_app";
  } else {
    status.in_app = "disabled";
  }

  if (!params.channels.telegram || !params.settings.telegramEnabled) {
    status.telegram = "disabled";
  } else if (inQuiet) {
    status.telegram = "suppressed_quiet_hours";
  } else {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
    if (!token || !chatId) {
      status.telegram = "simulated_unconfigured";
    } else {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `[Crash-Risk ${params.severity.toUpperCase()}] ${params.title}\n\n${params.summary}`,
          }),
          signal: AbortSignal.timeout(8000),
        });
        status.telegram = res.ok ? "sent" : `error_http_${res.status}`;
      } catch (err) {
        status.telegram = `error_${err instanceof Error ? err.message : "network"}`;
      }
    }
  }

  if (!params.channels.email || !params.settings.emailEnabled) {
    status.email = "disabled";
  } else if (inQuiet) {
    status.email = "suppressed_quiet_hours";
  } else {
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const to = process.env.ALERT_EMAIL_TO?.trim();
    const from = process.env.ALERT_EMAIL_FROM?.trim() || "alerts@crash-risk-monitor.local";
    if (!resendKey || !to) {
      status.email = "simulated_unconfigured";
    } else {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${resendKey}`,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject: `[Crash-Risk ${params.severity.toUpperCase()}] ${params.title}`,
            text: `${params.title}\n\n${params.summary}\n\nEducational monitor only.`,
          }),
          signal: AbortSignal.timeout(8000),
        });
        status.email = res.ok ? "sent" : `error_http_${res.status}`;
      } catch (err) {
        status.email = `error_${err instanceof Error ? err.message : "network"}`;
      }
    }
  }

  return status;
}

/**
 * Evaluates all enabled alert rules against live macro/risk/news values,
 * respecting cooldown windows cleanly and logging fired events into `alert_events`.
 */
export async function evaluateAndDispatchAlerts(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  metricOverrides?: Record<string, number | null>;
}): Promise<{ firedCount: number; events: AlertEventView[] }> {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  seedDefaultAlertRulesIfNeeded(db);
  const settings = getAlertChannelSettings(db);
  const metrics = collectCurrentAlertMetrics({ db, sqlite });
  if (options?.metricOverrides) {
    for (const [k, v] of Object.entries(options.metricOverrides)) {
      metrics.set(k, v);
    }
  }

  const rules = db.select().from(schema.alertRules).all();
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const fired: AlertEventView[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const val = metrics.get(rule.metricKey) ?? null;
    const triggered = checkOperator(val, rule.operator as AlertOperator, rule.threshold);
    if (!triggered) continue;

    if (rule.lastTriggeredUtc) {
      const lastMs = Date.parse(rule.lastTriggeredUtc);
      if (Number.isFinite(lastMs) && nowMs - lastMs < rule.cooldownMinutes * 60_000) {
        continue;
      }
    }

    let channels = { inApp: true, telegram: true, email: true };
    try {
      channels = JSON.parse(rule.channelsJson) as typeof channels;
    } catch {
      // keep defaults
    }

    const summary = `${rule.label}: observed ${val?.toFixed(2) ?? "N/A"} ${rule.unit} vs threshold ${rule.operator} ${rule.threshold} ${rule.unit}.`;
    const deliveryStatus = await dispatchToConfiguredChannels({
      title: rule.label,
      summary,
      severity: rule.severity,
      channels,
      settings,
      isTest: false,
    });

    const inserted = db
      .insert(schema.alertEvents)
      .values({
        ruleCode: rule.code,
        ruleLabel: rule.label,
        severity: rule.severity,
        metricValue: val,
        thresholdValue: rule.threshold,
        summary,
        channelsJson: JSON.stringify(channels),
        deliveryStatusJson: JSON.stringify(deliveryStatus),
        isTest: false,
        triggeredAtUtc: nowUtc,
        acknowledgedAtUtc: null,
      })
      .returning()
      .get();

    db.update(schema.alertRules)
      .set({ lastTriggeredUtc: nowUtc })
      .where(eq(schema.alertRules.id, rule.id))
      .run();

    fired.push({
      id: inserted.id,
      ruleCode: inserted.ruleCode,
      ruleLabel: inserted.ruleLabel,
      severity: inserted.severity,
      metricValue: inserted.metricValue,
      thresholdValue: inserted.thresholdValue,
      summary: inserted.summary,
      deliveryStatus,
      isTest: inserted.isTest,
      triggeredAtUtc: inserted.triggeredAtUtc,
      acknowledgedAtUtc: inserted.acknowledgedAtUtc,
    });
  }

  return { firedCount: fired.length, events: fired };
}

/**
 * Fires an explicit Test Alert immediately (bypassing quiet hours & threshold checks)
 * across configured notification channels and records it into `alert_events`.
 */
export async function fireTestAlertEvent(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
  customSummary?: string;
}): Promise<AlertEventView> {
  const db = options?.db ?? getDb();
  const settings = getAlertChannelSettings(db);
  const nowUtc = new Date().toISOString();
  const summary =
    options?.customSummary?.trim() ||
    "Manual test alert triggered from Crash-Risk Command Center verifying In-App / Telegram / Email routing.";

  const channels = { inApp: true, telegram: true, email: true };
  const deliveryStatus = await dispatchToConfiguredChannels({
    title: "Test Alert Verification",
    summary,
    severity: "info",
    channels,
    settings,
    isTest: true,
  });

  const row = db
    .insert(schema.alertEvents)
    .values({
      ruleCode: "manual_test_alert",
      ruleLabel: "Manual Channel Test Alert",
      severity: "info",
      metricValue: null,
      thresholdValue: null,
      summary,
      channelsJson: JSON.stringify(channels),
      deliveryStatusJson: JSON.stringify(deliveryStatus),
      isTest: true,
      triggeredAtUtc: nowUtc,
      acknowledgedAtUtc: null,
    })
    .returning()
    .get();

  return {
    id: row.id,
    ruleCode: row.ruleCode,
    ruleLabel: row.ruleLabel,
    severity: row.severity,
    metricValue: row.metricValue,
    thresholdValue: row.thresholdValue,
    summary: row.summary,
    deliveryStatus,
    isTest: row.isTest,
    triggeredAtUtc: row.triggeredAtUtc,
    acknowledgedAtUtc: row.acknowledgedAtUtc,
  };
}

export function loadAlertsDashboardPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  sqlite?: Database.Database;
}): AlertsDashboardPayload {
  const db = options?.db ?? getDb();
  const sqlite = options?.sqlite ?? getSqlite();
  seedDefaultAlertRulesIfNeeded(db);
  const settings = getAlertChannelSettings(db);
  const metrics = collectCurrentAlertMetrics({ db, sqlite });

  const hktHour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Hong_Kong",
      hour: "2-digit",
      hour12: false,
    }).format(new Date())
  );
  const quietHoursActiveNow =
    settings.quietHoursEnabled &&
    isInsideQuietHoursHkt(hktHour, settings.quietHoursStartHkt, settings.quietHoursEndHkt);

  const ruleRows = db.select().from(schema.alertRules).all();
  const rules: AlertRuleView[] = ruleRows.map((r) => {
    const val = metrics.get(r.metricKey) ?? null;
    let channels = { inApp: true, telegram: true, email: true };
    try {
      channels = JSON.parse(r.channelsJson) as typeof channels;
    } catch {
      // default
    }
    return {
      id: r.id,
      code: r.code,
      label: r.label,
      metricKey: r.metricKey,
      operator: r.operator as AlertOperator,
      threshold: r.threshold,
      unit: r.unit,
      cooldownMinutes: r.cooldownMinutes,
      severity: r.severity,
      enabled: r.enabled,
      channels,
      lastTriggeredUtc: r.lastTriggeredUtc,
      currentValue: val !== null ? Number(val.toFixed(2)) : null,
      wouldTriggerNow: r.enabled && checkOperator(val, r.operator as AlertOperator, r.threshold),
    };
  });

  const eventRows = db
    .select()
    .from(schema.alertEvents)
    .orderBy(desc(schema.alertEvents.id))
    .limit(40)
    .all();

  const events: AlertEventView[] = eventRows.map((e) => {
    let deliveryStatus: Record<string, string> = {};
    try {
      deliveryStatus = JSON.parse(e.deliveryStatusJson) as Record<string, string>;
    } catch {
      deliveryStatus = {};
    }
    return {
      id: e.id,
      ruleCode: e.ruleCode,
      ruleLabel: e.ruleLabel,
      severity: e.severity,
      metricValue: e.metricValue,
      thresholdValue: e.thresholdValue,
      summary: e.summary,
      deliveryStatus,
      isTest: e.isTest,
      triggeredAtUtc: e.triggeredAtUtc,
      acknowledgedAtUtc: e.acknowledgedAtUtc,
    };
  });

  const briefingRows = db
    .select()
    .from(schema.dailyBriefings)
    .orderBy(desc(schema.dailyBriefings.generatedAtUtc))
    .limit(14)
    .all();
  const briefings: DailyBriefingView[] = briefingRows.map((b) => {
    let facts: DailyBriefingView["facts"] = {
      asOfDate: b.briefingDate,
      generatedAtUtc: b.generatedAtUtc,
      compositeScore: 0,
      quantScore: 0,
      newsOverlayPts: 0,
      bandName: "Unknown",
      change1d: null,
      change1w: null,
      p10In3mPct: null,
      p20In6mPct: null,
      p30In12mPct: null,
      topNearTermScenario: "B",
      topNearTermPct: null,
      nearTermBreakdown: [],
      topCategoryMovers: [],
      topNewsStories: [],
      escalatedNarratives: [],
    };
    try {
      facts = JSON.parse(b.factsJson) as DailyBriefingView["facts"];
    } catch {
      // keep safe empty structure
    }
    return {
      briefingDate: b.briefingDate,
      kind: b.kind === "preopen" ? "preopen" : b.kind === "manual" ? "manual" : "morning",
      headline: b.headline,
      markdownBody: b.markdownBody,
      generatorMode:
        b.generatorMode === "gemini" || b.generatorMode === "anthropic"
          ? b.generatorMode
          : "deterministic_json",
      facts,
      generatedAtUtc: b.generatedAtUtc,
    };
  });

  return {
    mode: getAppMode().mode,
    settings,
    channelStatus: getAlertChannelConfigStatus(),
    quietHoursActiveNow,
    preOpenSchedule: getNysePreOpenScheduleHkt(),
    rules,
    events,
    briefings,
  };
}
