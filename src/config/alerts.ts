import { z } from "zod";
import { getUsMarketStatus } from "@/lib/time/market-hours";

export const ALERT_OPERATORS = ["gt", "gte", "lt", "lte", "abs_gte", "eq"] as const;
export type AlertOperator = (typeof ALERT_OPERATORS)[number];

export interface DefaultAlertRuleSpec {
  code: string;
  label: string;
  metricKey: string;
  operator: AlertOperator;
  threshold: number;
  unit: string;
  cooldownMinutes: number;
  severity: "warning" | "high" | "critical";
  defaultEnabled?: boolean;
  description: string;
}

/**
 * Default alert rules matching SPEC.md Section 2.11 verbatim.
 */
export const DEFAULT_ALERT_RULES: DefaultAlertRuleSpec[] = [
  {
    code: "hy_oas_400",
    label: "High-Yield Credit Spread > 4.0%",
    metricKey: "hy_oas_pct",
    operator: "gt",
    threshold: 4.0,
    unit: "%",
    cooldownMinutes: 720,
    severity: "warning",
    description: "ICE BofA US High Yield OAS crosses 400 bps (4.0%).",
  },
  {
    code: "hy_oas_450",
    label: "High-Yield Credit Spread > 4.5%",
    metricKey: "hy_oas_pct",
    operator: "gt",
    threshold: 4.5,
    unit: "%",
    cooldownMinutes: 720,
    severity: "high",
    description: "ICE BofA US High Yield OAS crosses 450 bps (4.5%).",
  },
  {
    code: "hy_oas_500",
    label: "High-Yield Credit Spread > 5.0%",
    metricKey: "hy_oas_pct",
    operator: "gt",
    threshold: 5.0,
    unit: "%",
    cooldownMinutes: 360,
    severity: "critical",
    description: "ICE BofA US High Yield OAS crosses 500 bps systemic credit warning.",
  },
  {
    code: "vix_close_25",
    label: "VIX > 25",
    metricKey: "vix_level",
    operator: "gt",
    threshold: 25,
    unit: "pts",
    cooldownMinutes: 480,
    severity: "warning",
    description: "CBOE Volatility Index rises above 25.",
  },
  {
    code: "vix_close_30",
    label: "VIX > 30",
    metricKey: "vix_level",
    operator: "gt",
    threshold: 30,
    unit: "pts",
    cooldownMinutes: 360,
    severity: "critical",
    description: "CBOE Volatility Index spikes above 30 panic threshold.",
  },
  {
    code: "yield_10y_threshold",
    label: "10-Year US Treasury Yield Above Set Level",
    metricKey: "yield_10y_pct",
    operator: "gt",
    threshold: 4.75,
    unit: "%",
    cooldownMinutes: 720,
    severity: "warning",
    description: "Nominal 10Y Treasury yield breaks user threshold (default 4.75%).",
  },
  {
    code: "curve_inversion",
    label: "Yield Curve Inversion (10Y-2Y or 10Y-3M < 0)",
    metricKey: "yield_curve_min_pct",
    operator: "lt",
    threshold: 0,
    unit: "%",
    cooldownMinutes: 1440,
    severity: "warning",
    description: "Either the 10Y-2Y or 10Y-3M Treasury spread is inverted below 0.00%.",
  },
  {
    code: "spx_below_200dma",
    label: "S&P 500 Below 200-Day Moving Average",
    metricKey: "spx_vs_200dma_pct",
    operator: "lt",
    threshold: 0,
    unit: "%",
    cooldownMinutes: 720,
    severity: "high",
    description: "S&P 500 closes below its 200-day simple moving average.",
  },
  {
    code: "composite_jump_05",
    label: "Composite Risk Moves >= 0.50 pts in 1 Day",
    metricKey: "composite_1d_abs_change",
    operator: "gte",
    threshold: 0.5,
    unit: "pts",
    cooldownMinutes: 720,
    severity: "high",
    description: "Single-day shift in composite crash risk reaches 0.50 or more.",
  },
  {
    code: "p10_3m_above_35",
    label: "3-Month >=10% Drop Probability > 35%",
    metricKey: "prob_10_3m_pct",
    operator: "gt",
    threshold: 35,
    unit: "%",
    cooldownMinutes: 720,
    severity: "high",
    description: "Near-term Scenario C+D+E combined drawdown probability exceeds 35%.",
  },
  {
    code: "sahm_rule_trigger",
    label: "Sahm Recession Indicator >= 0.50",
    metricKey: "sahm_indicator",
    operator: "gte",
    threshold: 0.5,
    unit: "pp",
    cooldownMinutes: 1440,
    severity: "critical",
    description: "Real-time Sahm unemployment rule meets or exceeds 0.50 percentage points.",
  },
  {
    code: "credit_stress_news",
    label: "High-Severity Credit / Bank / Private Credit News",
    metricKey: "high_sev_credit_news_count",
    operator: "gte",
    threshold: 1,
    unit: "stories",
    cooldownMinutes: 240,
    severity: "critical",
    description:
      "Active high-severity (4-5) story tagged credit_stress, bank_stress, or private_credit.",
  },
  {
    code: "quant_lppls_bubble",
    label: "Quant Lab: LPPLS Bubble Confidence > 50%",
    metricKey: "quant_lppls_confidence_pct",
    operator: "gt",
    threshold: 50,
    unit: "%",
    cooldownMinutes: 1440,
    severity: "high",
    defaultEnabled: false,
    description:
      "Optional Quant Lab rule (off by default): Sornette LPPLS bubble criticality confidence exceeds 0.50 (50%).",
  },
  {
    code: "quant_absorption_shift",
    label: "Quant Lab: Absorption Ratio Shift > 1.0 SD",
    metricKey: "quant_absorption_delta_ar",
    operator: "gt",
    threshold: 1.0,
    unit: "SD",
    cooldownMinutes: 1440,
    severity: "high",
    defaultEnabled: false,
    description:
      "Optional Quant Lab rule (off by default): cross-sector Absorption Ratio standardized shift exceeds 1.0 standard deviation.",
  },
  {
    code: "quant_stress_consensus",
    label: "Quant Lab: >= 4 of 10 Experimental Models Say Stress",
    metricKey: "quant_stress_count",
    operator: "gte",
    threshold: 4,
    unit: "models",
    cooldownMinutes: 1440,
    severity: "warning",
    defaultEnabled: false,
    description:
      "Optional Quant Lab rule (off by default): experimental research consensus reaches at least 4 models in Stress.",
  },
];

export const AlertChannelSettingsSchema = z.object({
  inAppEnabled: z.boolean().default(true),
  telegramEnabled: z.boolean().default(true),
  emailEnabled: z.boolean().default(true),
  quietHoursEnabled: z.boolean().default(true),
  quietHoursStartHkt: z.number().int().min(0).max(23).default(23),
  quietHoursEndHkt: z.number().int().min(0).max(23).default(7),
  morningBriefHktHour: z.number().int().min(0).max(23).default(7),
  morningBriefHktMinute: z.number().int().min(0).max(59).default(30),
  preOpenLeadMinutes: z.number().int().min(15).max(120).default(30),
  retentionDays: z.number().int().min(7).max(730).default(180),
  backupKeepCount: z.number().int().min(3).max(90).default(14),
});

export type AlertChannelSettings = z.infer<typeof AlertChannelSettingsSchema>;

export const DEFAULT_ALERT_CHANNEL_SETTINGS: AlertChannelSettings =
  AlertChannelSettingsSchema.parse({});

/**
 * Checks whether a Hong Kong hour currently sits inside quiet hours (handling overnight wrap).
 */
export function isInsideQuietHoursHkt(
  hktHour: number,
  startHour: number,
  endHour: number
): boolean {
  if (startHour === endHour) return false;
  if (startHour > endHour) {
    return hktHour >= startHour || hktHour < endHour;
  }
  return hktHour >= startHour && hktHour < endHour;
}

/**
 * Computes today's/next NYSE Pre-Open Briefing target time in HKT dynamically from US Eastern DST.
 * NYSE regular open is 09:30 ET -> 30m earlier is 09:00 ET (21:00 HKT during EDT, 22:00 HKT during EST).
 */
export function getNysePreOpenScheduleHkt(now: Date = new Date()): {
  isEdt: boolean;
  openEtLabel: string;
  preOpenHktLabel: string;
  targetEtHour: number;
  targetEtMinute: number;
} {
  const status = getUsMarketStatus(now);
  const etParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "short",
  }).formatToParts(now);
  const tzName = etParts.find((p) => p.type === "timeZoneName")?.value ?? "EST";
  const isEdt = tzName.includes("EDT");
  return {
    isEdt,
    openEtLabel: isEdt ? "09:30 EDT (21:30 HKT)" : "09:30 EST (22:30 HKT)",
    preOpenHktLabel: isEdt
      ? "21:00 HKT (30m before US EDT open)"
      : "22:00 HKT (30m before US EST open)",
    targetEtHour: 9,
    targetEtMinute: 0,
    ...({ marketState: status.state } as Record<string, unknown>),
  };
}

/**
 * Official 2026-2027 Federal Reserve FOMC decision dates (announcement on Day 2, 14:00 ET).
 */
export const FOMC_DATES_2026_2027: Array<{
  date: string;
  title: string;
  note: string;
}> = [
  {
    date: "2026-12-09",
    title: "FOMC Rate Decision & SEP Projections",
    note: "December FOMC statement + Summary of Economic Projections (14:00 ET / 03:00 HKT+1)",
  },
  {
    date: "2027-01-27",
    title: "FOMC Policy Decision",
    note: "January FOMC rate decision & Chair press conference",
  },
  {
    date: "2027-03-17",
    title: "FOMC Rate Decision & SEP Projections",
    note: "March FOMC statement + dot plot projections",
  },
  {
    date: "2027-04-28",
    title: "FOMC Policy Decision",
    note: "Spring FOMC policy statement & briefing",
  },
  {
    date: "2027-06-09",
    title: "FOMC Rate Decision & SEP Projections",
    note: "June FOMC statement + Summary of Economic Projections",
  },
];
