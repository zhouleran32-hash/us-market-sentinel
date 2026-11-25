import { desc, eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import { FOMC_DATES_2026_2027 } from "@/config/alerts";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getAppMode } from "@/lib/mode";
import { DEMO_EQUITY_FUNDAMENTALS } from "@/lib/opportunities/demo-data";

export const CreateCalendarEventSchema = z.object({
  title: z.string().trim().min(2).max(120),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  eventTimeHkt: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .default("20:30"),
  category: z.enum(["custom", "portfolio", "macro"]).default("custom"),
  ticker: z.string().trim().max(12).nullable().optional(),
  impactLevel: z.enum(["low", "medium", "high"]).default("medium"),
  note: z.string().trim().max(240).nullable().optional(),
});

export interface CalendarEventItem {
  id: string;
  dbId?: number;
  title: string;
  eventDate: string;
  eventTimeHkt: string;
  eventTimeEtLabel: string;
  category: "fomc" | "macro_release" | "earnings" | "custom" | "portfolio" | "macro";
  ticker: string | null;
  impactLevel: "low" | "medium" | "high";
  note: string | null;
  sourceName: string;
  isEditable: boolean;
}

export interface CalendarDashboardPayload {
  mode: "DEMO" | "LIVE";
  asOfDate: string;
  events: CalendarEventItem[];
  next7DaysEvents: CalendarEventItem[];
}

function nthWeekdayOfMonth(year: number, monthZero: number, weekday: number, nth: number): string {
  const first = new Date(Date.UTC(year, monthZero, 1));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return new Date(Date.UTC(year, monthZero, day)).toISOString().slice(0, 10);
}

function buildProjectedMacroReleases(fromDate: string): CalendarEventItem[] {
  const out: CalendarEventItem[] = [];
  const start = new Date(`${fromDate}T00:00:00Z`);

  for (let mOffset = 0; mOffset <= 3; mOffset++) {
    const dt = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + mOffset, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();

    // Nonfarm Payrolls (BLS): typically 1st Friday at 08:30 ET (20:30/21:30 HKT)
    const nfpDate = nthWeekdayOfMonth(y, m, 5, 1);
    if (nfpDate >= fromDate) {
      out.push({
        id: `macro-nfp-${nfpDate}`,
        title: "US Nonfarm Payrolls & Unemployment Rate (BLS)",
        eventDate: nfpDate,
        eventTimeHkt: "21:30",
        eventTimeEtLabel: "08:30 ET",
        category: "macro_release",
        ticker: null,
        impactLevel: "high",
        note: "Key labor & Sahm rule release from Bureau of Labor Statistics.",
        sourceName: "BLS Projected Release",
        isEditable: false,
      });
    }

    // US CPI (BLS): ~12th-14th business day / 2nd Wednesday
    const cpiDate = nthWeekdayOfMonth(y, m, 3, 2);
    if (cpiDate >= fromDate) {
      out.push({
        id: `macro-cpi-${cpiDate}`,
        title: "US Consumer Price Index (CPI Release)",
        eventDate: cpiDate,
        eventTimeHkt: "21:30",
        eventTimeEtLabel: "08:30 ET",
        category: "macro_release",
        ticker: null,
        impactLevel: "high",
        note: "Headline & Core CPI YoY inflation benchmark.",
        sourceName: "BLS Projected Release",
        isEditable: false,
      });
    }

    // Core PCE & Personal Income (BEA): last Friday of month
    const pceDate = nthWeekdayOfMonth(y, m, 5, 4);
    if (pceDate >= fromDate) {
      out.push({
        id: `macro-pce-${pceDate}`,
        title: "US Core PCE Price Index (BEA)",
        eventDate: pceDate,
        eventTimeHkt: "21:30",
        eventTimeEtLabel: "08:30 ET",
        category: "macro_release",
        ticker: null,
        impactLevel: "high",
        note: "Federal Reserve preferred inflation gauge.",
        sourceName: "BEA Projected Release",
        isEditable: false,
      });
    }
  }
  return out;
}

function convertHktTimeToEtApproximate(hktTime: string): string {
  const [hStr, mStr] = hktTime.split(":");
  const h = Number(hStr);
  if (!Number.isFinite(h)) return "—";
  const etHour = (h - 13 + 24) % 24;
  return `${String(etHour).padStart(2, "0")}:${mStr ?? "00"} EST`;
}

export function loadCalendarDashboardPayload(options?: {
  db?: BetterSQLite3Database<typeof schema>;
  nowDate?: string;
}): CalendarDashboardPayload {
  const db = options?.db ?? getDb();
  const mode = getAppMode().mode;
  const todayIso = options?.nowDate ?? new Date().toISOString().slice(0, 10);
  const plus7Iso = new Date(Date.parse(`${todayIso}T00:00:00Z`) + 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const items: CalendarEventItem[] = [];

  // 1. Official FOMC schedule
  for (const fomc of FOMC_DATES_2026_2027) {
    if (fomc.date >= todayIso) {
      items.push({
        id: `fomc-${fomc.date}`,
        title: fomc.title,
        eventDate: fomc.date,
        eventTimeHkt: "03:00",
        eventTimeEtLabel: "14:00 ET",
        category: "fomc",
        ticker: null,
        impactLevel: "high",
        note: fomc.note,
        sourceName: "Federal Reserve FOMC Calendar",
        isEditable: false,
      });
    }
  }

  // 2. Recurring Monthly Macro Releases (CPI, NFP, PCE)
  items.push(...buildProjectedMacroReleases(todayIso));

  // 3. Screened Equity & Watchlist Earnings from SQLite (or Demo fixtures)
  const equityRows =
    mode === "DEMO" ? DEMO_EQUITY_FUNDAMENTALS : db.select().from(schema.equityFundamentals).all();

  for (const eqRow of equityRows) {
    if (eqRow.nextEarningsDate && eqRow.nextEarningsDate >= todayIso) {
      items.push({
        id: `earn-${eqRow.ticker}-${eqRow.nextEarningsDate}`,
        title: `${eqRow.ticker} (${eqRow.name}) Quarterly Earnings`,
        eventDate: eqRow.nextEarningsDate,
        eventTimeHkt: "05:00",
        eventTimeEtLabel: "AMC / BMO ET",
        category: "earnings",
        ticker: eqRow.ticker,
        impactLevel: [
          "NVDA",
          "MSFT",
          "AAPL",
          "AMZN",
          "META",
          "GOOGL",
          "TSLA",
          "PLTR",
          "MU",
        ].includes(eqRow.ticker)
          ? "high"
          : "medium",
        note: `Sector: ${eqRow.sector} · Beta ${eqRow.beta?.toFixed(2) ?? "N/A"}`,
        sourceName: eqRow.sourceName,
        isEditable: false,
      });
    }
  }

  // 4. Custom user catalysts from SQLite `calendar_events`
  const customRows = db
    .select()
    .from(schema.calendarEvents)
    .orderBy(desc(schema.calendarEvents.id))
    .all();
  for (const row of customRows) {
    items.push({
      id: `custom-${row.id}`,
      dbId: row.id,
      title: row.title,
      eventDate: row.eventDate,
      eventTimeHkt: row.eventTimeHkt,
      eventTimeEtLabel: convertHktTimeToEtApproximate(row.eventTimeHkt),
      category: row.category === "portfolio" || row.category === "macro" ? row.category : "custom",
      ticker: row.ticker,
      impactLevel:
        row.impactLevel === "high" || row.impactLevel === "low" ? row.impactLevel : "medium",
      note: row.note,
      sourceName: "Manual Calendar Entry",
      isEditable: true,
    });
  }

  items.sort((a, b) =>
    `${a.eventDate}T${a.eventTimeHkt}`.localeCompare(`${b.eventDate}T${b.eventTimeHkt}`)
  );

  const next7DaysEvents = items.filter((e) => e.eventDate >= todayIso && e.eventDate <= plus7Iso);

  return {
    mode,
    asOfDate: todayIso,
    events: items,
    next7DaysEvents,
  };
}

export function deleteCustomCalendarEvent(
  id: number,
  db: BetterSQLite3Database<typeof schema> = getDb()
): boolean {
  const existing = db
    .select()
    .from(schema.calendarEvents)
    .where(eq(schema.calendarEvents.id, id))
    .get();
  if (!existing) return false;
  db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.id, id)).run();
  return true;
}
