import type { NextRequest } from "next/server";

export type DisplayTimezone = "Asia/Hong_Kong" | "America/New_York";

export type MarketSessionState = "pre-market" | "open" | "after-hours" | "closed";

export interface MarketStatusInfo {
  state: MarketSessionState;
  label: string;
  isEarlyClose: boolean;
  reason?: string;
  nyDate: string;
  nyTimeLabel: string;
  hktTimeLabel: string;
}

const NY_TZ = "America/New_York";
const HKT_TZ = "Asia/Hong_Kong";

/**
 * Format a UTC Date (or ISO string) for display in Hong Kong Time or US Eastern Time.
 */
export function formatDisplayTime(
  input: Date | string,
  tz: DisplayTimezone = "Asia/Hong_Kong",
  includeDate = true
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "Invalid date";

  const shortZone = tz === "Asia/Hong_Kong" ? "HKT" : "ET";
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    ...(includeDate ? { year: "numeric", month: "short", day: "2-digit" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  return `${formatted} ${shortZone}`;
}

/** Extract YYYY-MM-DD, weekday (0=Sun..6=Sat), hour, and minute in a given IANA timezone. */
function getZoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour === "24" ? "0" : map.hour);
  const minute = Number(map.minute);
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekday = weekdayMap[map.weekday ?? ""] ?? 0;
  const isoDate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return { year, month, day, weekday, hour, minute, isoDate };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Anonymous Gregorian Easter algorithm (returns month 1-12 and day 1-31). */
function getEasterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function nthWeekdayOfMonth(year: number, month: number, weekday: number, nth: number): string {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return formatYmd(year, month, day);
}

function lastWeekdayOfMonth(year: number, month: number, weekday: number): string {
  const lastDate = new Date(Date.UTC(year, month, 0));
  const lastDow = lastDate.getUTCDay();
  const diff = (lastDow - weekday + 7) % 7;
  return formatYmd(year, month, lastDate.getUTCDate() - diff);
}

/**
 * Observe a fixed-date NYSE holiday:
 * - Sunday -> following Monday
 * - Saturday -> preceding Friday (except Jan 1 on Saturday, when Dec 31 remains open per NYSE Rule 7.2)
 */
function observedFixedHoliday(year: number, month: number, day: number): string | null {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  if (dow === 0) {
    const mon = new Date(Date.UTC(year, month - 1, day + 1));
    return formatYmd(mon.getUTCFullYear(), mon.getUTCMonth() + 1, mon.getUTCDate());
  }
  if (dow === 6) {
    // NYSE stays open on Dec 31 when Jan 1 falls on a Saturday.
    if (month === 1 && day === 1) return null;
    const fri = new Date(Date.UTC(year, month - 1, day - 1));
    return formatYmd(fri.getUTCFullYear(), fri.getUTCMonth() + 1, fri.getUTCDate());
  }
  return formatYmd(year, month, day);
}

/** Return map of YYYY-MM-DD -> holiday name for a calendar year. */
export function getNyseHolidays(year: number): Map<string, string> {
  const holidays = new Map<string, string>();

  const newYear = observedFixedHoliday(year, 1, 1);
  if (newYear) holidays.set(newYear, "New Year's Day");

  holidays.set(nthWeekdayOfMonth(year, 1, 1, 3), "Martin Luther King Jr. Day");
  holidays.set(nthWeekdayOfMonth(year, 2, 1, 3), "Washington's Birthday");

  const easter = getEasterSunday(year);
  const goodFridayDate = new Date(Date.UTC(year, easter.month - 1, easter.day - 2));
  holidays.set(
    formatYmd(
      goodFridayDate.getUTCFullYear(),
      goodFridayDate.getUTCMonth() + 1,
      goodFridayDate.getUTCDate()
    ),
    "Good Friday"
  );

  holidays.set(lastWeekdayOfMonth(year, 5, 1), "Memorial Day");

  if (year >= 2022) {
    const juneteenth = observedFixedHoliday(year, 6, 19);
    if (juneteenth) holidays.set(juneteenth, "Juneteenth National Independence Day");
  }

  const july4 = observedFixedHoliday(year, 7, 4);
  if (july4) holidays.set(july4, "Independence Day");

  holidays.set(nthWeekdayOfMonth(year, 9, 1, 1), "Labor Day");
  holidays.set(nthWeekdayOfMonth(year, 11, 4, 4), "Thanksgiving Day");

  const christmas = observedFixedHoliday(year, 12, 25);
  if (christmas) holidays.set(christmas, "Christmas Day");

  return holidays;
}

/** Return map of YYYY-MM-DD -> early-close reason (13:00 ET regular close) for a calendar year. */
export function getNyseEarlyCloses(year: number): Map<string, string> {
  const earlyCloses = new Map<string, string>();
  const holidays = getNyseHolidays(year);

  // Day before Independence Day (July 3) if it is a weekday and not itself a holiday.
  const jul3 = new Date(Date.UTC(year, 6, 3));
  const jul3Dow = jul3.getUTCDay();
  const jul3Str = formatYmd(year, 7, 3);
  if (jul3Dow >= 1 && jul3Dow <= 5 && !holidays.has(jul3Str)) {
    earlyCloses.set(jul3Str, "Day Before Independence Day (13:00 ET close)");
  }

  // Day after Thanksgiving (Friday following 4th Thursday in November).
  const thanksgiving = nthWeekdayOfMonth(year, 11, 4, 4);
  const tgDay = Number(thanksgiving.slice(8, 10));
  earlyCloses.set(formatYmd(year, 11, tgDay + 1), "Day After Thanksgiving (13:00 ET close)");

  // Christmas Eve (Dec 24) if it is a weekday and not the observed Christmas holiday.
  const dec24 = new Date(Date.UTC(year, 11, 24));
  const dec24Dow = dec24.getUTCDay();
  const dec24Str = formatYmd(year, 12, 24);
  if (dec24Dow >= 1 && dec24Dow <= 5 && !holidays.has(dec24Str)) {
    earlyCloses.set(dec24Str, "Christmas Eve (13:00 ET close)");
  }

  return earlyCloses;
}

/** Compute the live US stock market session status from a UTC timestamp. */
export function getUsMarketStatus(now: Date = new Date()): MarketStatusInfo {
  const ny = getZoneParts(now, NY_TZ);
  const holidays = getNyseHolidays(ny.year);
  const earlyCloses = getNyseEarlyCloses(ny.year);

  const nyTimeLabel = formatDisplayTime(now, NY_TZ, false);
  const hktTimeLabel = formatDisplayTime(now, HKT_TZ, false);

  const holidayName = holidays.get(ny.isoDate);
  if (ny.weekday === 0 || ny.weekday === 6 || holidayName) {
    return {
      state: "closed",
      label: holidayName ? `Closed (${holidayName})` : "Closed (Weekend)",
      isEarlyClose: false,
      reason: holidayName ?? "Weekend",
      nyDate: ny.isoDate,
      nyTimeLabel,
      hktTimeLabel,
    };
  }

  const earlyReason = earlyCloses.get(ny.isoDate);
  const isEarlyClose = Boolean(earlyReason);
  const minutesSinceMidnight = ny.hour * 60 + ny.minute;
  const regularCloseMinutes = isEarlyClose ? 13 * 60 : 16 * 60;
  const afterHoursCloseMinutes = isEarlyClose ? 17 * 60 : 20 * 60;

  if (minutesSinceMidnight >= 4 * 60 && minutesSinceMidnight < 9 * 60 + 30) {
    return {
      state: "pre-market",
      label: isEarlyClose ? "Pre-Market (Early Close Day)" : "Pre-Market",
      isEarlyClose,
      reason: earlyReason,
      nyDate: ny.isoDate,
      nyTimeLabel,
      hktTimeLabel,
    };
  }

  if (minutesSinceMidnight >= 9 * 60 + 30 && minutesSinceMidnight < regularCloseMinutes) {
    return {
      state: "open",
      label: isEarlyClose ? "Market Open (13:00 ET Close)" : "Market Open",
      isEarlyClose,
      reason: earlyReason,
      nyDate: ny.isoDate,
      nyTimeLabel,
      hktTimeLabel,
    };
  }

  if (
    minutesSinceMidnight >= regularCloseMinutes &&
    minutesSinceMidnight < afterHoursCloseMinutes
  ) {
    return {
      state: "after-hours",
      label: "After-Hours",
      isEarlyClose,
      reason: earlyReason,
      nyDate: ny.isoDate,
      nyTimeLabel,
      hktTimeLabel,
    };
  }

  return {
    state: "closed",
    label: "Closed",
    isEarlyClose,
    reason: earlyReason,
    nyDate: ny.isoDate,
    nyTimeLabel,
    hktTimeLabel,
  };
}

/** Read cookie safely from NextRequest or cookie header when needed. */
export function parseDisplayTimezone(value: string | undefined): DisplayTimezone {
  return value === "America/New_York" ? "America/New_York" : "Asia/Hong_Kong";
}

export function isRequestHttps(req: NextRequest): boolean {
  return req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
}
