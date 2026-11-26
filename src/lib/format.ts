import { formatDisplayTime, type DisplayTimezone } from "@/lib/time/market-hours";

/** True typographic minus sign (Unicode U+2212) required by SPEC.md 2.16. */
export const MINUS_SIGN = "\u2212";

/** Typographic multiplication sign (Unicode U+00D7) for ratios like 45.8×. */
export const TIMES_SIGN = "\u00d7";

function isValidNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeZero(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

function formatFixedNumeric(value: number, decimals: number, signed = false): string {
  const clean = normalizeZero(value, decimals);
  const absFormatted = Math.abs(clean).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  if (clean < 0) return `${MINUS_SIGN}${absFormatted}`;
  if (signed && clean > 0) return `+${absFormatted}`;
  return absFormatted;
}

/**
 * Format basis points with thousands separators and zero decimals (e.g., 1,405 bps).
 */
export function formatBasisPoints(
  value: number | null | undefined,
  options?: { signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  return `${formatFixedNumeric(value, 0, options?.signed)} bps`;
}

/**
 * Format percentage with no space before %, true minus sign, and 1–2 decimals (e.g., −0.53%).
 */
export function formatPercent(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 2;
  return `${formatFixedNumeric(value, decimals, options?.signed)}%`;
}

/**
 * Format ratios with one decimal and multiplication sign (e.g., 45.8×).
 */
export function formatRatio(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 1;
  return `${formatFixedNumeric(value, decimals, options?.signed)}${TIMES_SIGN}`;
}

/**
 * Format risk score point contributions with 2 decimals and the full word "points".
 */
export function formatScorePoints(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 2;
  return `${formatFixedNumeric(value, decimals, options?.signed)} points`;
}

/**
 * Format a general composite or pillar score (e.g., 6.69).
 */
export function formatScore(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 2;
  return formatFixedNumeric(value, decimals, options?.signed);
}

/**
 * Format a plain numeric quantity with thousands separators and true minus sign.
 */
export function formatNumber(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 2;
  return formatFixedNumeric(value, decimals, options?.signed);
}

/**
 * Format USD currency cleanly with true minus sign before '$' (e.g., −$1,500).
 */
export function formatCurrency(
  value: number | null | undefined,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const decimals = options?.decimals ?? 0;
  const clean = normalizeZero(value, decimals);
  const absFormatted = Math.abs(clean).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (clean < 0) return `${MINUS_SIGN}$${absFormatted}`;
  if (options?.signed && clean > 0) return `+$${absFormatted}`;
  return `$${absFormatted}`;
}

/**
 * Expand abbreviated technical units into plain English (no pts/obs/eps/wt in UI).
 */
export function spellOutUnit(rawUnit: string): string {
  const normalized = rawUnit.trim();
  const lower = normalized.toLowerCase();
  if (lower === "pts" || lower === "point") return "points";
  if (lower === "obs") return "observations";
  if (lower === "eps") return "episodes";
  if (lower === "wt") return "weight";
  if (lower === "x" || normalized === "×") return TIMES_SIGN;
  return normalized;
}

/**
 * Unified indicator value formatter respecting unit semantics:
 * - bps: integer with commas (1,405 bps)
 * - %: 2 decimals by default, true minus, no space (−0.53%)
 * - x / ×: 1 decimal ratio (45.8×)
 * - USD B / $: formatted cleanly
 */
export function formatIndicatorValue(
  value: number | null | undefined,
  unit: string,
  options?: { decimals?: number; signed?: boolean }
): string {
  if (!isValidNumber(value)) return "N/A";
  const trimmed = unit.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "bps") {
    return formatBasisPoints(value, { signed: options?.signed });
  }
  if (lower === "%") {
    return formatPercent(value, { decimals: options?.decimals ?? 2, signed: options?.signed });
  }
  if (lower === "x" || trimmed === TIMES_SIGN) {
    return formatRatio(value, { decimals: options?.decimals ?? 1, signed: options?.signed });
  }
  if (lower === "pts" || lower === "points") {
    return formatScorePoints(value, { decimals: options?.decimals ?? 2, signed: options?.signed });
  }
  if (lower === "count" || lower === "sectors") {
    return `${formatFixedNumeric(value, 0, options?.signed)} sectors`;
  }
  if (lower === "index") {
    return formatFixedNumeric(value, options?.decimals ?? 2, options?.signed);
  }
  if (lower === "z" || lower === "ratio") {
    return formatFixedNumeric(value, options?.decimals ?? 2, options?.signed);
  }

  return `${formatFixedNumeric(value, options?.decimals ?? 2, options?.signed)} ${spellOutUnit(trimmed)}`;
}

/**
 * Singular/plural helper spelling out count phrases ("1 episode", "66 episodes").
 */
export function formatCount(count: number, singular: string, plural?: string): string {
  const form = count === 1 ? singular : (plural ?? `${singular}s`);
  return `${count.toLocaleString("en-US")} ${form}`;
}

/**
 * Format an ISO timestamp or YYYY-MM-DD observation date in the active timezone (HKT default).
 */
export function formatAsOf(
  input: string | Date | null | undefined,
  tz: DisplayTimezone = "Asia/Hong_Kong"
): string {
  if (!input) return "Unavailable";
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, d] = input.trim().split("-").map(Number);
    if (y && m && d) {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(new Date(Date.UTC(y, m - 1, d)));
    }
  }
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}T00:00:00/.test(input.trim())) {
    const datePart = input.trim().slice(0, 10);
    return formatAsOf(datePart, tz);
  }
  return formatDisplayTime(input, tz, true);
}

/**
 * Explain an indicator's human-readable comparison between two states.
 */
export function getRiskDirectionSemantics(riskDeltaPoints: number | null | undefined): {
  direction: "higher" | "lower" | "flat";
  arrowSymbol: string;
  label: string;
} {
  if (!isValidNumber(riskDeltaPoints) || Math.abs(riskDeltaPoints) < 0.0005) {
    return { direction: "flat", arrowSymbol: "→", label: "unchanged" };
  }
  if (riskDeltaPoints > 0) {
    return { direction: "higher", arrowSymbol: "↑", label: "higher risk" };
  }
  return { direction: "lower", arrowSymbol: "↓", label: "lower risk" };
}
